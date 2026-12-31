import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, 'public');
const distDir = path.join(__dirname, 'dist');
const staticDir = fs.existsSync(path.join(publicDir, 'index.html')) ? publicDir : distDir;
const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const app = express();

// Expose only the public Firebase web config JSON required by client SDK
app.get('/firebase-applet-config.json', (req, res) => {
  if (!fs.existsSync(firebaseConfigPath)) {
    return res.status(404).json({ error: 'Firebase configuration not found' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/json').sendFile(firebaseConfigPath);
});

app.get(['/admin', '/admin/', '/dashboard'], (req, res) => {
  res.redirect(302, '/dashboard.html');
});

app.use(express.static(staticDir));

app.use((req, res) => {
  const indexPath = path.join(staticDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  res.status(404).type('text/plain').send('index.html not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Lerone V4 static server listening on http://${HOST}:${PORT} (serving ${path.basename(staticDir)}/)`);
});
