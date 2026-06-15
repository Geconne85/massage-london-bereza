// ============================================================
// THE BEREZA METHOD — Unified CMS Admin Panel Local Server
// Access: http://localhost:3001/admin/
// ============================================================
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = __dirname;
const DATA_FILE = path.join(ROOT, 'data', 'content.json');
const IMG_DIR = path.join(ROOT, 'public', 'images');
const PORT = 3001;

// Ensure images folder exists
if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Session and Auth Configuration
const SECRET = process.env.ADMIN_PASSWORD || 'bereza2026';

function generateToken() {
  const expires = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  const data = `admin:${expires}`;
  const signature = crypto.createHmac('sha256', SECRET).update(data).digest('hex');
  return `${data}:${signature}`;
}

function verifyToken(token) {
  if (!token) return false;
  const parts = token.split(':');
  if (parts.length !== 3) return false;
  const [user, expiresStr, signature] = parts;
  const expires = parseInt(expiresStr, 10);
  if (isNaN(expires) || expires < Date.now()) return false;
  
  const data = `${user}:${expires}`;
  const expectedSignature = crypto.createHmac('sha256', SECRET).update(data).digest('hex');
  return signature === expectedSignature;
}

function requireAuth(req, res, next) {
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/sid=([^;]+)/);
  if (match && verifyToken(match[1])) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// ---------- Serve Static Assets ----------
// Serve images from public/images directly
app.use('/images', express.static(IMG_DIR));
app.use('/admin/img', express.static(IMG_DIR));

// Serve Admin Dashboard HTML
app.get('/admin', (req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'admin', 'index.html'));
});
app.get('/admin/index.html', (req, res) => {
  res.sendFile(path.join(ROOT, 'public', 'admin', 'index.html'));
});

// ---------- Unified Local CMS APIs ----------
app.all('/api/admin', async (req, res) => {
  const { action } = req.query;

  // 1. Handle Login
  if (req.method === 'POST' && action === 'login') {
    const { user, pass } = req.body;
    if (user === 'admin' && pass === SECRET) {
      const token = generateToken();
      res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; Max-Age=604800`);
      return res.status(200).json({ ok: true });
    }
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // 2. Handle Logout
  if (action === 'logout') {
    res.setHeader('Set-Cookie', 'sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    return res.status(200).json({ ok: true });
  }

  // Auth Guard for all other CMS APIs
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/sid=([^;]+)/);
  if (!match || !verifyToken(match[1])) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    // 3. Get Content JSON
    if (req.method === 'GET' && action === 'content') {
      const content = fs.readFileSync(DATA_FILE, 'utf-8');
      return res.status(200).json(JSON.parse(content));
    }

    // 4. Save Content JSON
    if (req.method === 'POST' && action === 'content') {
      fs.writeFileSync(DATA_FILE, JSON.stringify(req.body, null, 2));
      return res.status(200).json({ ok: true });
    }

    // 5. Patch specific field in JSON
    if (req.method === 'POST' && action === 'patch') {
      const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
      const parts = req.body.path.split('.');
      let obj = data;
      for (let i = 0; i < parts.length - 1; i++) {
        obj = obj[parts[i]];
      }
      obj[parts[parts.length - 1]] = req.body.value;
      fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
      return res.status(200).json({ ok: true });
    }

    // 6. List Images in public/images
    if (req.method === 'GET' && action === 'images') {
      const files = fs.readdirSync(IMG_DIR)
        .filter(f => /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(f))
        .map(f => {
          const stat = fs.statSync(path.join(IMG_DIR, f));
          return {
            name: f,
            size: Math.round(stat.size / 1024) + ' KB',
            url: `/images/${f}`
          };
        });
      return res.status(200).json(files);
    }

    // 7. Upload Image (saves base64 directly to local folder)
    if (req.method === 'POST' && action === 'upload') {
      const { name, content } = req.body;
      if (!name || !content) {
        return res.status(400).json({ error: 'Missing filename or content body' });
      }
      const sanitizedName = name.replace(/[^a-zA-Z0-9._-]/g, '-');
      const targetPath = path.join(IMG_DIR, sanitizedName);
      fs.writeFileSync(targetPath, Buffer.from(content, 'base64'));
      return res.status(200).json({ ok: true, filename: sanitizedName });
    }

    // 8. Delete Image
    if (req.method === 'DELETE' && action === 'delete') {
      const { name } = req.query;
      if (!name) return res.status(400).json({ error: 'Missing image name' });
      const targetPath = path.join(IMG_DIR, name);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
      return res.status(200).json({ ok: true });
    }

    // 9. Get raw page HTML
    if (req.method === 'GET' && action === 'page-html') {
      const { path: relPath } = req.query;
      if (!relPath) return res.status(400).json({ error: 'Missing path query parameter' });
      const targetPath = path.join(ROOT, relPath);
      if (!fs.existsSync(targetPath)) return res.status(404).json({ error: 'File not found' });
      const html = fs.readFileSync(targetPath, 'utf-8');
      return res.status(200).json({ html });
    }

    // 10. Save raw page HTML
    if (req.method === 'POST' && action === 'page-html') {
      const { path: relPath, html } = req.body;
      if (!relPath || html === undefined) {
        return res.status(400).json({ error: 'Missing path or html content body' });
      }
      const targetPath = path.join(ROOT, relPath);
      if (!targetPath.startsWith(ROOT)) return res.status(403).json({ error: 'Forbidden' });
      fs.writeFileSync(targetPath, html);
      return res.status(200).json({ ok: true });
    }

    // 11. List editable pages
    if (req.method === 'GET' && action === 'pages') {
      const pages = [
        { path: 'index.html' },
        { path: 'about/index.html' },
        { path: 'services/index.html' },
        { path: 'pricing/index.html' },
        { path: 'faq/index.html' },
        { path: 'contact/index.html' },
        { path: 'book/index.html' },
        { path: 'reviews/index.html' },
        { path: 'blog/index.html' },
        { path: 'gift-vouchers/index.html' },
        { path: 'quiz/index.html' },
        { path: 'terms/index.html' },
        { path: 'privacy/index.html' }
      ];
      return res.status(200).json(pages);
    }

    return res.status(400).json({ error: 'Invalid action parameter' });

  } catch (e) {
    console.error('Local API error:', e);
    return res.status(500).json({ error: e.message || 'Local API Error' });
  }
});

app.listen(PORT, () => {
  console.log('\n✨ ==========================================');
  console.log('   THE BEREZA METHOD — Unified Local CMS');
  console.log('   URL:   http://localhost:' + PORT + '/admin/');
  console.log('   Login: admin / ' + SECRET);
  console.log('==========================================\n');
});
