import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import pdf from 'pdf-parse';
import { tmpdir } from 'os';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// Ensure uploads directory exists (use /tmp for serverless)
const uploadsDir = process.env.VERCEL ? path.join(tmpdir(), 'uploads') : path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + '-' + file.originalname);
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB limit
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

// In-memory storage for source data metadata
let sources = [];
let aiNodes = [];

// Upload endpoint
app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const fileType = req.file.mimetype.split('/')[0];
    const source = {
      id: Date.now().toString(),
      name: req.file.originalname,
      path: req.file.path,
      url: `/uploads/${req.file.filename}`,
      type: fileType,
      mimetype: req.file.mimetype,
      size: req.file.size,
      uploadedAt: new Date().toISOString(),
      content: null
    };

    // Extract text content for AI processing
    if (req.file.mimetype === 'application/pdf') {
      try {
        const dataBuffer = fs.readFileSync(req.file.path);
        const pdfData = await pdf(dataBuffer);
        source.content = pdfData.text;
      } catch (err) {
        console.error('PDF parsing error:', err);
      }
    } else if (req.file.mimetype.startsWith('text/')) {
      try {
        source.content = fs.readFileSync(req.file.path, 'utf-8');
      } catch (err) {
        console.error('Text file reading error:', err);
      }
    }

    sources.push(source);
    res.json({ success: true, source });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// Get all sources
app.get('/api/sources', (req, res) => {
  res.json(sources);
});

// Get single source
app.get('/api/sources/:id', (req, res) => {
  const source = sources.find(s => s.id === req.params.id);
  if (!source) {
    return res.status(404).json({ error: 'Source not found' });
  }
  res.json(source);
});

// Delete source
app.delete('/api/sources/:id', (req, res) => {
  const index = sources.findIndex(s => s.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Source not found' });
  }

  const source = sources[index];
  try {
    if (fs.existsSync(source.path)) {
      fs.unlinkSync(source.path);
    }
  } catch (err) {
    console.error('File deletion error:', err);
  }

  sources.splice(index, 1);
  res.json({ success: true });
});

// Create AI assistant node
app.post('/api/ai-nodes', (req, res) => {
  const node = {
    id: Date.now().toString(),
    name: req.body.name || 'AI Assistant',
    type: req.body.type || 'general',
    connectedSources: req.body.connectedSources || [],
    config: req.body.config || {},
    createdAt: new Date().toISOString()
  };
  aiNodes.push(node);
  res.json({ success: true, node });
});

// Get all AI nodes
app.get('/api/ai-nodes', (req, res) => {
  res.json(aiNodes);
});

// Get single AI node with connected sources
app.get('/api/ai-nodes/:id', (req, res) => {
  const node = aiNodes.find(n => n.id === req.params.id);
  if (!node) {
    return res.status(404).json({ error: 'AI node not found' });
  }

  const connectedSourcesData = node.connectedSources
    .map(sourceId => sources.find(s => s.id === sourceId))
    .filter(Boolean);

  res.json({ ...node, sources: connectedSourcesData });
});

// Update AI node
app.put('/api/ai-nodes/:id', (req, res) => {
  const index = aiNodes.findIndex(n => n.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'AI node not found' });
  }

  aiNodes[index] = { ...aiNodes[index], ...req.body, id: req.params.id };
  res.json({ success: true, node: aiNodes[index] });
});

// Delete AI node
app.delete('/api/ai-nodes/:id', (req, res) => {
  const index = aiNodes.findIndex(n => n.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'AI node not found' });
  }

  aiNodes.splice(index, 1);
  res.json({ success: true });
});

// Execute AI node action (simulated)
app.post('/api/ai-nodes/:id/execute', (req, res) => {
  const node = aiNodes.find(n => n.id === req.params.id);
  if (!node) {
    return res.status(404).json({ error: 'AI node not found' });
  }

  const connectedSourcesData = node.connectedSources
    .map(sourceId => sources.find(s => s.id === sourceId))
    .filter(Boolean);

  const result = {
    nodeId: node.id,
    nodeName: node.name,
    executedAt: new Date().toISOString(),
    sourcesProcessed: connectedSourcesData.length,
    sources: connectedSourcesData.map(s => ({
      id: s.id,
      name: s.name,
      type: s.type,
      hasContent: !!s.content,
      contentPreview: s.content ? s.content.substring(0, 200) : null
    })),
    action: req.body.action || 'process',
    status: 'completed'
  };

  res.json(result);
});

// Export for Vercel serverless
export default app;

// For local development
if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}
