import express from 'express';
import cors from 'cors';
import multer from 'multer';
import pdf from 'pdf-parse/lib/pdf-parse.js';
import mammoth from 'mammoth';
import path from 'path';
import { fileURLToPath } from 'url';
import { randomUUID } from 'node:crypto';

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
const sessions = new Map();
const stopwords = new Set('about above after again against along also among and any are around as at back be because been before being below between both but by can could did do does during each few for from further get had has have he her here hers herself him himself his how i if in into is it its itself just me more most my myself nor not of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who why will with would you your yours yourself yourselves'.split(' '));

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function terms(text) {
  return [...new Set(normalize(text).split(' ').filter((word) => word.length > 2 && !stopwords.has(word)))];
}

function buildQuestions(text) {
  const clean = text.replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  const lines = clean.split('\n').map((line) => line.replace(/^[\s•*▪◦\-–—]+/, '').trim()).filter(Boolean);
  const facts = lines.filter((line) => line.length >= 20 && line.length <= 350 && terms(line).length >= 4);
  const deduped = [...new Set(facts)];
  const selected = deduped.slice(0, 6);

  if (selected.length >= 3) {
    return selected.map((fact, index) => ({
      id: index + 1,
      prompt: questionFor(fact, index),
      source: fact,
      concepts: terms(fact),
    }));
  }

  const sentences = clean.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length >= 25 && terms(s).length >= 5);
  const fallback = [...new Set(sentences)].slice(0, 6);
  if (fallback.length) return fallback.map((fact, index) => ({ id: index + 1, prompt: questionFor(fact, index), source: fact, concepts: terms(fact) }));

  return [{
    id: 1,
    prompt: 'What is one skill, achievement, or experience you would most like someone to remember from your resume?',
    source: clean.slice(0, 1000),
    concepts: terms(clean),
  }];
}

function questionFor(fact, index) {
  const prompts = [
    'Can you walk me through this experience in your own words?',
    'What did you contribute to this project or role?',
    'Which tools or skills did you use here, and why?',
    'What was the outcome of this work?',
    'What would you highlight about this experience in an interview?',
    'How did you approach this responsibility?',
  ];
  return prompts[index % prompts.length];
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.post('/api/resume', upload.single('resume'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Choose a resume file to get started.' });
    const filename = req.file.originalname;
    const extension = path.extname(filename).toLowerCase();
    let text;
    if (extension === '.pdf') text = (await pdf(req.file.buffer)).text;
    else if (extension === '.docx') text = (await mammoth.extractRawText({ buffer: req.file.buffer })).value;
    else if (extension === '.txt') text = req.file.buffer.toString('utf8');
    else return res.status(415).json({ error: 'Please upload a PDF, DOCX, or TXT file.' });

    text = text.replace(/[\t ]+/g, ' ').trim();
    if (text.length < 60) return res.status(422).json({ error: 'I couldn’t find enough readable text in that file. Try a text based PDF, DOCX, or TXT resume.' });
    const questions = buildQuestions(text);
    const id = randomUUID();
    const session = { questions, filename, expiresAt: Date.now() + 30 * 60 * 1000 };
    sessions.set(id, session);
    const expiryTimer = setTimeout(() => {
      if (sessions.get(id) === session) sessions.delete(id);
    }, 30 * 60 * 1000);
    expiryTimer.unref();
    res.json({ sessionId: id, filename, questionCount: questions.length, question: questions[0] });
  } catch (error) {
    console.error('Resume upload failed:', error.message);
    res.status(500).json({ error: 'I couldn’t read that resume. Please try another file.' });
  }
});

app.post('/api/answer', (req, res) => {
  const { sessionId, questionId, answer } = req.body ?? {};
  const session = sessions.get(sessionId);
  if (session && session.expiresAt < Date.now()) sessions.delete(sessionId);
  const activeSession = sessions.get(sessionId);
  if (!activeSession) return res.status(404).json({ error: 'This practice session has expired. Upload your resume to start again.' });
  const question = activeSession.questions.find((item) => item.id === Number(questionId));
  if (!question) return res.status(404).json({ error: 'Question not found.' });
  const answerTerms = new Set(terms(String(answer ?? '')));
  const matched = question.concepts.filter((term) => answerTerms.has(term));
  const coverage = matched.length / Math.max(question.concepts.length, 1);
  const correct = matched.length >= Math.min(2, question.concepts.length) && coverage >= 0.2;
  const next = activeSession.questions.find((item) => item.id === question.id + 1) ?? null;
  res.json({
    correct,
    matchedTerms: matched.length,
    totalTerms: question.concepts.length,
    knowledge: question.source,
    nextQuestion: next,
    finished: !next,
    note: correct ? 'Nice recall — your answer connects to the details on your resume.' : 'Not quite based on the wording in your resume. Use the reference below to refresh the details.',
  });
  if (!next) sessions.delete(sessionId);
});

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const distDir = path.resolve(currentDir, '../dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Recall server listening on http://localhost:${port}`));
