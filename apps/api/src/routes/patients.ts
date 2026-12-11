import crypto from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import type { DatabasePort, StoragePort } from '../services/ports.js';

const createPatientSchema = z.object({
  patientName: z.string().min(1).max(160),
  patientReferenceId: z.string().min(2).max(64).optional(),
  referenceInfo: z.string().max(400).optional(),
  consentRecorded: z.boolean().default(true),
});

const updatePatientSchema = z.object({
  patientName: z.string().min(1).max(160).optional(),
  referenceInfo: z.string().max(400).nullable().optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
});

const createVisitSchema = z.object({
  diseaseName: z.string().min(1).max(160),
  diseaseStage: z.string().min(1).max(120).default('Initial Consultation'),
  visitDate: z.string().datetime().optional(),
  medicalNotes: z.string().max(2000).optional(),
});

const updateVisitSchema = z.object({
  diseaseName: z.string().min(1).max(160).optional(),
  diseaseStage: z.string().min(1).max(120).optional(),
  visitDate: z.string().datetime().optional(),
  medicalNotes: z.string().max(2000).nullable().optional(),
});

const attachMediaSchema = z.object({
  fileId: z.string().uuid(),
  mediaType: z.enum(['photo', 'video']),
});

function generatePatientReferenceId(): string {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `PT-${year}-${suffix}`;
}

export function registerPatientRoutes(
  app: FastifyInstance,
  deps: { requireClinicalStaff: preHandlerHookHandler; db: DatabasePort; storage: StoragePort },
) {
  app.get('/api/patients/summary', { preHandler: deps.requireClinicalStaff }, async () => {
    return deps.db.getPatientDashboardSummary();
  });

  app.get('/api/patients', { preHandler: deps.requireClinicalStaff }, async (request) => {
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(24),
        search: z.string().max(120).optional(),
        disease: z.string().max(120).optional(),
        status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
        sort: z.enum(['latest_visit', 'newest', 'name', 'media']).default('latest_visit'),
      })
      .parse(request.query);

    const res = await deps.db.listPatients({
      page: query.page,
      pageSize: query.pageSize,
      sort: query.sort,
      ...(query.search ? { search: query.search } : {}),
      ...(query.disease ? { disease: query.disease } : {}),
      ...(query.status ? { status: query.status } : {}),
    });

    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.post('/api/patients', { preHandler: deps.requireClinicalStaff }, async (request, reply) => {
    const body = createPatientSchema.parse(request.body);
    const staff = request.authUser!.profile;

    const referenceId = body.patientReferenceId?.trim() || generatePatientReferenceId();
    const existing = await deps.db.getPatientByReferenceId(referenceId);
    if (existing) {
      throw new HttpError(
        409,
        'PATIENT_ID_EXISTS',
        `Patient folder with ID "${referenceId}" already exists.`,
      );
    }

    const patient = await deps.db.createPatient({
      patientName: body.patientName,
      patientReferenceId: referenceId,
      referenceInfo: body.referenceInfo ?? null,
      consentRecorded: body.consentRecorded,
      createdBy: staff.id,
    });

    await deps.db.recordActivity({
      memberId: staff.id,
      actionType: 'PATIENT_CREATED',
      metadata: {
        patientId: patient.id,
        patientName: patient.patientName,
        patientReferenceId: patient.patientReferenceId,
      },
    });

    return reply.code(201).send({ patient });
  });

  app.get('/api/patients/:id', { preHandler: deps.requireClinicalStaff }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const detail = await deps.db.getPatientDetail(id);
    if (!detail) {
      throw new HttpError(404, 'PATIENT_NOT_FOUND', 'Patient folder not found.');
    }
    return { patient: detail };
  });

  app.patch('/api/patients/:id', { preHandler: deps.requireClinicalStaff }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updatePatientSchema.parse(request.body);
    const staff = request.authUser!.profile;

    const patch: Partial<{ patientName: string; referenceInfo: string | null; status: 'ACTIVE' | 'ARCHIVED' }> =
      {};
    if (body.patientName !== undefined) patch.patientName = body.patientName;
    if (body.referenceInfo !== undefined) patch.referenceInfo = body.referenceInfo;
    if (body.status !== undefined) patch.status = body.status;

    const updated = await deps.db.updatePatient(id, patch);

    await deps.db.recordActivity({
      memberId: staff.id,
      actionType: 'PATIENT_UPDATED',
      metadata: { patientId: id, ...patch },
    });

    return { patient: updated };
  });

  app.post(
    '/api/patients/:id/visits',
    { preHandler: deps.requireClinicalStaff },
    async (request, reply) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const body = createVisitSchema.parse(request.body);
      const staff = request.authUser!.profile;

      const patient = await deps.db.getPatientById(id);
      if (!patient) {
        throw new HttpError(404, 'PATIENT_NOT_FOUND', 'Patient folder not found.');
      }

      const visit = await deps.db.createPatientVisit({
        patientId: patient.id,
        diseaseName: body.diseaseName,
        diseaseStage: body.diseaseStage,
        ...(body.visitDate ? { visitDate: body.visitDate } : {}),
        doctorId: staff.id,
        medicalNotes: body.medicalNotes ?? null,
      });

      await deps.db.recordActivity({
        memberId: staff.id,
        actionType: 'PATIENT_VISIT_CREATED',
        metadata: {
          patientId: patient.id,
          patientName: patient.patientName,
          patientReferenceId: patient.patientReferenceId,
          visitId: visit.id,
          visitNumber: visit.visitNumber,
          diseaseName: visit.diseaseName,
          diseaseStage: visit.diseaseStage,
        },
      });

      return reply.code(201).send({ visit });
    },
  );

  app.patch(
    '/api/patients/:id/visits/:visitId',
    { preHandler: deps.requireClinicalStaff },
    async (request) => {
      const { id, visitId } = z
        .object({ id: z.string().uuid(), visitId: z.string().uuid() })
        .parse(request.params);
      const body = updateVisitSchema.parse(request.body);
      const staff = request.authUser!.profile;

      const existing = await deps.db.getPatientVisitById(visitId);
      if (!existing || existing.patientId !== id) {
        throw new HttpError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
      }

      const patch: Partial<{
        diseaseName: string;
        diseaseStage: string;
        visitDate: string;
        medicalNotes: string | null;
      }> = {};
      if (body.diseaseName !== undefined) patch.diseaseName = body.diseaseName;
      if (body.diseaseStage !== undefined) patch.diseaseStage = body.diseaseStage;
      if (body.visitDate !== undefined) patch.visitDate = body.visitDate;
      if (body.medicalNotes !== undefined) patch.medicalNotes = body.medicalNotes;

      const updated = await deps.db.updatePatientVisit(visitId, patch);

      await deps.db.recordActivity({
        memberId: staff.id,
        actionType: 'PATIENT_VISIT_UPDATED',
        metadata: { patientId: id, visitId, ...patch },
      });

      return { visit: updated };
    },
  );

  app.post(
    '/api/patients/:id/visits/:visitId/media',
    { preHandler: deps.requireClinicalStaff },
    async (request, reply) => {
      const { id, visitId } = z
        .object({ id: z.string().uuid(), visitId: z.string().uuid() })
        .parse(request.params);
      const body = attachMediaSchema.parse(request.body);
      const staff = request.authUser!.profile;

      const [patient, visit, file] = await Promise.all([
        deps.db.getPatientById(id),
        deps.db.getPatientVisitById(visitId),
        deps.db.getFileById(body.fileId),
      ]);

      if (!patient) throw new HttpError(404, 'PATIENT_NOT_FOUND', 'Patient folder not found.');
      if (!visit || visit.patientId !== patient.id) {
        throw new HttpError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
      }
      if (!file || file.scope !== 'PATIENT') {
        throw new HttpError(404, 'FILE_NOT_FOUND', 'Uploaded clinical media file not found.');
      }
      if (file.uploadedBy !== staff.id && staff.role !== 'ADMIN') {
        throw new HttpError(403, 'FORBIDDEN', 'Cannot attach another user’s uploaded object.');
      }

      const media = await deps.db.attachPatientMedia({
        patientId: patient.id,
        visitId: visit.id,
        fileId: file.id,
        mediaType: body.mediaType,
        originalFilename: file.originalFileName,
        uploadedBy: staff.id,
      });

      await deps.db.recordActivity({
        memberId: staff.id,
        fileId: file.id,
        actionType: 'PATIENT_MEDIA_UPLOADED',
        metadata: {
          patientId: patient.id,
          patientName: patient.patientName,
          visitId: visit.id,
          visitNumber: visit.visitNumber,
          mediaType: media.mediaType,
          fileSizeBytes: file.fileSizeBytes,
        },
      });

      return reply.code(201).send({ media });
    },
  );

  app.post(
    '/api/patients/media/:mediaId/signed-url',
    { preHandler: deps.requireClinicalStaff },
    async (request) => {
      const { mediaId } = z.object({ mediaId: z.string().uuid() }).parse(request.params);
      const body = z
        .object({ disposition: z.enum(['inline', 'attachment']).default('inline') })
        .parse(request.body ?? {});
      const staff = request.authUser!.profile;

      const media = await deps.db.getPatientMediaById(mediaId);
      if (!media) {
        throw new HttpError(404, 'MEDIA_NOT_FOUND', 'Patient media item not found.');
      }

      const proto =
        (request.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
        request.protocol;
      const host =
        (request.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
        request.headers.host;
      const baseUrl = host ? `${proto}://${host}` : '';

      const url = await deps.storage.generateSignedReadUrl({
        objectKey: media.objectKey,
        fileName: media.originalFilename,
        disposition: body.disposition,
        expiresInSeconds: 300, // 5-minute short-lived URL for confidential clinical media
        ...(baseUrl ? { baseUrl } : {}),
      });

      await deps.db.recordActivity({
        memberId: staff.id,
        fileId: media.fileId,
        actionType:
          body.disposition === 'attachment' ? 'PATIENT_MEDIA_DOWNLOADED' : 'PATIENT_MEDIA_PREVIEWED',
        metadata: {
          patientId: media.patientId,
          visitId: media.visitId,
          mediaId: media.id,
          fileSizeBytes: media.fileSizeBytes,
        },
      });

      return {
        url,
        expiresInSeconds: 300,
        fileName: media.originalFilename,
        mimeType: media.mimeType,
      };
    },
  );

  app.delete(
    '/api/patients/media/:mediaId',
    { preHandler: deps.requireClinicalStaff },
    async (request) => {
      const { mediaId } = z.object({ mediaId: z.string().uuid() }).parse(request.params);
      const staff = request.authUser!.profile;

      const media = await deps.db.getPatientMediaById(mediaId);
      if (!media) {
        throw new HttpError(404, 'MEDIA_NOT_FOUND', 'Patient media item not found.');
      }
      if (staff.role !== 'ADMIN' && media.uploadedBy !== staff.id) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Only an administrator or the uploading doctor can remove patient media.',
        );
      }

      await deps.db.deletePatientMedia(media.id);
      await deps.storage.deleteObject(media.objectKey);
      await deps.db.softDeleteFile(media.fileId);

      await deps.db.recordActivity({
        memberId: staff.id,
        fileId: media.fileId,
        actionType: 'PATIENT_MEDIA_DELETED',
        metadata: {
          patientId: media.patientId,
          visitId: media.visitId,
          mediaId: media.id,
          originalFilename: media.originalFilename,
        },
      });

      return { deleted: true, id: media.id };
    },
  );
}
