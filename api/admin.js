import crypto from 'crypto';

// Repository Configuration
const OWNER = 'Geconne85';
const REPO = 'massage-london-bereza';
const BRANCH = 'main';
const SECRET = process.env.ADMIN_PASSWORD || 'bereza2026';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;

// Cookie Helper
function parseCookies(cookieHeader) {
  const list = {};
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    list[parts.shift().trim()] = decodeURI(parts.join('='));
  });
  return list;
}

// HMAC stateless token verification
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

// GitHub API Helpers
async function githubRequest(path, method = 'GET', body = null) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN environment variable is missing on Vercel. Please configure it in your project settings.');
  }
  const headers = {
    'Authorization': `token ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github.v3+json',
    'User-Agent': 'Vercel-Admin-CMS'
  };
  if (body) {
    headers['Content-Type'] = 'application/json';
  }
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${path}`;
  const options = {
    method,
    headers,
    body: body ? JSON.stringify(body) : null
  };
  const res = await fetch(url, options);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub API error (${res.status}): ${errText}`);
  }
  return res.json();
}

export default async function handler(req, res) {
  const { action } = req.query;

  // Handle Login
  if (req.method === 'POST' && action === 'login') {
    const { user, pass } = req.body;
    if (user === 'admin' && pass === SECRET) {
      const token = generateToken();
      res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800`);
      return res.status(200).json({ ok: true });
    }
    return res.status(401).json({ error: 'Invalid username or password' });
  }

  // Handle Logout
  if (action === 'logout') {
    res.setHeader('Set-Cookie', 'sid=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT');
    return res.status(200).json({ ok: true });
  }

  // Auth Guard for all other API endpoints
  const cookies = parseCookies(req.headers.cookie);
  if (!verifyToken(cookies.sid)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    // 1. Get Content JSON
    if (req.method === 'GET' && action === 'content') {
      try {
        const fileInfo = await githubRequest('data/content.json');
        const content = Buffer.from(fileInfo.content, 'base64').toString('utf8');
        return res.status(200).json(JSON.parse(content));
      } catch (e) {
        // Fallback for local simulation if token is not available yet
        if (!GITHUB_TOKEN) {
          const fs = await import('fs');
          const pathModule = await import('path');
          const localDataPath = pathModule.join(process.cwd(), 'data', 'content.json');
          if (fs.existsSync(localDataPath)) {
            return res.status(200).json(JSON.parse(fs.readFileSync(localDataPath, 'utf-8')));
          }
        }
        throw e;
      }
    }

    // 2. Save Content JSON
    if (req.method === 'POST' && action === 'content') {
      const fileInfo = await githubRequest('data/content.json');
      const sha = fileInfo.sha;
      const jsonContent = JSON.stringify(req.body, null, 2);
      await githubRequest('data/content.json', 'PUT', {
        message: 'CMS Update: content.json',
        content: Buffer.from(jsonContent).toString('base64'),
        sha,
        branch: BRANCH
      });
      return res.status(200).json({ ok: true });
    }

    // 3. Patch specific field in JSON
    if (req.method === 'POST' && action === 'patch') {
      const fileInfo = await githubRequest('data/content.json');
      const sha = fileInfo.sha;
      const content = JSON.parse(Buffer.from(fileInfo.content, 'base64').toString('utf8'));
      
      const parts = req.body.path.split('.');
      let obj = content;
      for (let i = 0; i < parts.length - 1; i++) {
        obj = obj[parts[i]];
      }
      obj[parts[parts.length - 1]] = req.body.value;

      const jsonContent = JSON.stringify(content, null, 2);
      await githubRequest('data/content.json', 'PUT', {
        message: `CMS Patch: ${req.body.path}`,
        content: Buffer.from(jsonContent).toString('base64'),
        sha,
        branch: BRANCH
      });
      return res.status(200).json({ ok: true });
    }

    // 4. List Images in public/images
    if (req.method === 'GET' && action === 'images') {
      const files = await githubRequest('public/images');
      const imgFiles = files
        .filter(f => f.type === 'file' && /\.(jpg|jpeg|png|webp|gif|svg)$/i.test(f.name))
        .map(f => ({
          name: f.name,
          size: Math.round(f.size / 1024) + ' KB',
          url: `/images/${f.name}`
        }));
      return res.status(200).json(imgFiles);
    }

    // 5. Upload Image
    if (req.method === 'POST' && action === 'upload') {
      const { name, content } = req.body; // base64 encoded file content
      if (!name || !content) {
        return res.status(400).json({ error: 'Missing filename or content body' });
      }
      
      const sanitizedName = name.replace(/[^a-zA-Z0-9._-]/g, '-');
      const imgPath = `public/images/${sanitizedName}`;
      
      // Check if file already exists to get SHA (for overwrite)
      let sha = null;
      try {
        const fileInfo = await githubRequest(imgPath);
        sha = fileInfo.sha;
      } catch (e) {
        // Doesn't exist, ignore
      }

      await githubRequest(imgPath, 'PUT', {
        message: `CMS Upload image: ${sanitizedName}`,
        content, // already base64 encoded from client
        sha,
        branch: BRANCH
      });

      return res.status(200).json({ ok: true, filename: sanitizedName });
    }

    // 6. Delete Image
    if (req.method === 'DELETE' && action === 'delete') {
      const { name } = req.query;
      if (!name) return res.status(400).json({ error: 'Missing image name' });
      const imgPath = `public/images/${name}`;
      const fileInfo = await githubRequest(imgPath);
      await githubRequest(imgPath, 'DELETE', {
        message: `CMS Delete image: ${name}`,
        sha: fileInfo.sha,
        branch: BRANCH
      });
      return res.status(200).json({ ok: true });
    }

    // 7. Get raw page HTML
    if (req.method === 'GET' && action === 'page-html') {
      const { path } = req.query;
      if (!path) return res.status(400).json({ error: 'Missing path query parameter' });
      const fileInfo = await githubRequest(path);
      const html = Buffer.from(fileInfo.content, 'base64').toString('utf8');
      return res.status(200).json({ html });
    }

    // 8. Save raw page HTML
    if (req.method === 'POST' && action === 'page-html') {
      const { path, html } = req.body;
      if (!path || html === undefined) {
        return res.status(400).json({ error: 'Missing path or html content body' });
      }
      const fileInfo = await githubRequest(path);
      await githubRequest(path, 'PUT', {
        message: `CMS Edit HTML page: ${path}`,
        content: Buffer.from(html).toString('base64'),
        sha: fileInfo.sha,
        branch: BRANCH
      });
      return res.status(200).json({ ok: true });
    }

    // 9. List editable pages
    if (req.method === 'GET' && action === 'pages') {
      // Return hardcoded list of major static pages in the repo to save requests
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
    console.error('Serverless function error:', e);
    return res.status(500).json({ error: e.message || 'Serverless API Error' });
  }
}
