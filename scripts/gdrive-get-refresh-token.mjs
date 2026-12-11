/**
 * One-time helper to authorize TeamVault's private Google Drive folder (drive.file scope)
 * and print GOOGLE_DRIVE_REFRESH_TOKEN + GOOGLE_DRIVE_FOLDER_ID.
 *
 * Usage (PowerShell):
 *   $env:GOOGLE_DRIVE_CLIENT_ID="YOUR_CLIENT_ID"
 *   $env:GOOGLE_DRIVE_CLIENT_SECRET="YOUR_CLIENT_SECRET"
 *   node scripts/gdrive-get-refresh-token.mjs
 */
import http from 'node:http';
import crypto from 'node:crypto';

const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
const redirectUri = 'http://127.0.0.1:53682/callback';

if (!clientId || !clientSecret) {
  console.error('Set GOOGLE_DRIVE_CLIENT_ID and GOOGLE_DRIVE_CLIENT_SECRET first.');
  process.exit(1);
}

const state = crypto.randomBytes(16).toString('hex');
const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
authUrl.searchParams.set('client_id', clientId);
authUrl.searchParams.set('redirect_uri', redirectUri);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.file');
authUrl.searchParams.set('access_type', 'offline');
authUrl.searchParams.set('prompt', 'consent');
authUrl.searchParams.set('state', state);

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1:53682');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404).end('Not found');
      return;
    }
    const code = reqUrl.searchParams.get('code');
    const returnedState = reqUrl.searchParams.get('state');
    if (!code || returnedState !== state) {
      res.writeHead(400).end('Invalid OAuth callback state/code.');
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenJson = await tokenRes.json();
    if (!tokenRes.ok || !tokenJson.refresh_token) {
      res.writeHead(500).end(`Token exchange failed: ${JSON.stringify(tokenJson)}`);
      return;
    }

    // Create private "TeamVault Storage" folder in Google Drive (accessible via drive.file scope)
    const folderRes = await fetch('https://www.googleapis.com/drive/v3/files', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'TeamVault Storage',
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    const folderJson = await folderRes.json();
    if (!folderRes.ok || !folderJson.id) {
      res.writeHead(500).end(`Folder creation failed: ${JSON.stringify(folderJson)}`);
      return;
    }

    console.log('\n=== Copy these into apps/api/.env and Render ===');
    console.log(`STORAGE_PROVIDER=gdrive`);
    console.log(`GOOGLE_DRIVE_CLIENT_ID=${clientId}`);
    console.log(`GOOGLE_DRIVE_CLIENT_SECRET=${clientSecret}`);
    console.log(`GOOGLE_DRIVE_REFRESH_TOKEN=${tokenJson.refresh_token}`);
    console.log(`GOOGLE_DRIVE_FOLDER_ID=${folderJson.id}`);
    console.log('===============================================\n');

    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<h2>TeamVault Google Drive connected! You can close this window and check your terminal.</h2>');
    setTimeout(() => process.exit(0), 500);
  } catch (err) {
    res.writeHead(500).end(String(err));
  }
});

server.listen(53682, '127.0.0.1', () => {
  console.log('\nOpen this URL in your browser and sign in with lovelysriram1712@gmail.com:\n');
  console.log(authUrl.toString());
  console.log('\nWaiting for Google OAuth callback on http://127.0.0.1:53682/callback ...');
});
