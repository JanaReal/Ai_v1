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
const stopwords = new Set('about above after again against along also among and any are around as at back be because been before being below between both but by can could did do does doing during each few for from further get got had has have he her here hers herself him himself his how i if in into is it its itself just me more most my myself nor not of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who why will with would you your yours yourself yourselves resume cv tell show give please find list describe explain mention'.split(' '));

function normalize(text) {
  return text.toLowerCase().replace(/[^a-z0-9+#.\s-]/g, ' ').replace(/\s+/g, ' ').trim();
}

function terms(text) {
  return [...new Set(normalize(text).split(' ').filter((word) => word.length > 2 && !stopwords.has(word)).map((word) => {
    if (word.length > 6 && word.endsWith('ing')) return word.slice(0, -3).replace(/(.)\1$/, '$1');
    if (word.length > 5 && word.endsWith('ed')) return word.slice(0, -2);
    if (word.length > 5 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
    if (word.length > 4 && word.endsWith('s')) return word.slice(0, -1);
    return word;
  }))];
}

const sectionNames = new Map([
  ['experience', 'Experience'], ['work experience', 'Experience'], ['employment', 'Experience'], ['professional experience', 'Experience'],
  ['projects', 'Projects'], ['personal projects', 'Projects'], ['key projects', 'Projects'],
  ['skills', 'Skills'], ['technical skills', 'Skills'], ['technologies', 'Skills'],
  ['education', 'Education'], ['certifications', 'Certifications'], ['certificates', 'Certifications'],
  ['summary', 'Summary'], ['profile', 'Summary'], ['about', 'Summary'],
]);
const actionStarts = /^(?:led|built|developed|created|designed|implemented|launched|managed|delivered|improved|increased|reduced|automated|analyzed|analysed|migrated|deployed|owned|collaborated|supported|engineered|coordinated|introduced|drove|achieved)\b/i;

function extractFacts(text) {
  const normalizedText = text.replace(/([•▪◦])/g, '\n$1');
  const rawLines = normalizedText.replace(/\r/g, '').split('\n');
  const facts = [];
  let section = 'Resume';
  let pending = '';
  const flush = () => {
    const value = pending.replace(/\s+/g, ' ').trim();
    if (value.length >= 28 && value.length <= 420 && terms(value).length >= 4) facts.push({ text: value, section });
    pending = '';
  };

  for (const raw of rawLines) {
    const line = raw.replace(/^[\s•*▪◦\-–—]+/, '').replace(/[\t ]+/g, ' ').trim();
    if (!line) { flush(); continue; }
    const heading = line.toLowerCase().replace(/[:\s]+$/, '');
    if (sectionNames.has(heading)) { flush(); section = sectionNames.get(heading); continue; }
    if (/^(?:\d{1,2}[\/.-])|(?:https?:\/\/)|(?:www\.)/i.test(line) || line.length < 18) continue;

    const startsNewFact = /^(?:[•*▪◦\-–—])/.test(raw.trim()) || actionStarts.test(line) || /^\d+[.)]/.test(raw.trim());
    if (startsNewFact) flush();
    if (!pending) pending = line;
    else if (pending.length + line.length < 420) pending += ` ${line}`;
    else { flush(); pending = line; }
    if (/[.!?]$/.test(line)) flush();
  }
  flush();

  if (facts.length < 2) {
    for (const sentence of normalizedText.split(/(?<=[.!?;])\s+|\n+/).map((value) => value.trim())) {
      if (sentence.length >= 28 && sentence.length <= 420 && terms(sentence).length >= 4) facts.push({ text: sentence, section: 'Resume' });
    }
  }

  const seen = new Set();
  return facts.filter((fact) => {
    const key = normalize(fact.text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function factPriority(fact) {
  const value = fact.text.toLowerCase();
  let score = fact.section === 'Experience' || fact.section === 'Projects' ? 5 : fact.section === 'Summary' ? 3 : fact.section === 'Education' ? 2 : fact.section === 'Skills' ? 1 : 0;
  if (/\d+\s?%|\$\s?\d|\d+x\b|\d+\s+(?:users|customers|clients|projects|teams)/i.test(value)) score += 4;
  if (/\b(?:led|built|developed|created|designed|implemented|launched|improved|increased|reduced|automated|delivered|achieved)\b/.test(value)) score += 2;
  if (terms(value).length > 25) score -= 2;
  return score;
}

function keyConcepts(text) {
  const words = terms(text).filter((word) => !/^(?:experience|responsible|responsibilities|including|various|multiple|using|worked|work|team|teams|project|projects|support|supported|helped|assist|assisted)$/.test(word));
  return words.slice(0, 9);
}

function questionFor(fact, index) {
  const value = fact.text;
  const metric = value.match(/(?:\d+\s?%|\$\s?\d[\d,.]*|\d+x\b|\d+\s+(?:users|customers|clients|projects|teams))/i)?.[0];
  const action = value.match(/\b(?:built|developed|created|designed|implemented|launched|automated|migrated|deployed|introduced|improved|increased|reduced|led|managed|delivered|analyzed|analysed)\b/i)?.[0];
  const topic = value.replace(/\s+/g, ' ').slice(0, 115).replace(/[.;,]$/, '');
  if (metric) return `You mention ${metric} in this result. What did you do to achieve it?`;
  if (/collaborat|stakeholder|cross-functional|partnered|coordinat/i.test(value)) return `You mention working with others on “${topic}.” How did you coordinate the work?`;
  if (/\b(?:python|javascript|typescript|react|node(?:\.js)?|sql|aws|azure|figma|java|c\+\+|machine learning|excel)\b/i.test(value)) return `Which tools or skills from “${topic}” did you use most, and what did you use them to do?`;
  if (action && /\b(?:built|developed|created|designed|implemented|launched|automated|migrated|deployed|introduced)\b/i.test(action)) return `You mention that you ${action.toLowerCase()} “${topic}.” What problem were you solving, and what part did you own?`;
  if (/\b(?:improved|increased|reduced|optimized|optimised|achieved)\b/i.test(value)) return `What changes did you make in “${topic},” and how did you measure the outcome?`;
  if (fact.section === 'Skills') return `Which skill in “${topic}” have you used most recently, and what did you accomplish with it?`;
  const variants = [
    `What was your personal contribution to “${topic}”?`,
    `What was the most challenging part of “${topic},” and how did you handle it?`,
    `If you were discussing “${topic}” in an interview, what outcome would you highlight?`,
  ];
  return variants[index % variants.length];
}

function buildQuestions(facts) {
  const ranked = [...facts].sort((a, b) => factPriority(b) - factPriority(a));
  const selected = [];
  const sectionsSeen = new Map();
  for (const fact of ranked) {
    if ((sectionsSeen.get(fact.section) ?? 0) >= 3) continue;
    selected.push(fact);
    sectionsSeen.set(fact.section, (sectionsSeen.get(fact.section) ?? 0) + 1);
    if (selected.length === 6) break;
  }
  return selected.map((fact, index) => ({
    id: index + 1,
    prompt: questionFor(fact, index),
    source: fact.text,
    section: fact.section,
    concepts: keyConcepts(fact.text),
  }));
}

function retrieveFacts(facts, query) {
  const queryWords = terms(query);
  const broadOverview = /\b(?:about me|about myself|tell me about yourself|summary|overview|background)\b/i.test(query);
  const desiredSection = /\b(?:skill|skills|technology|technologies|tools|stack|programming)\b/i.test(query) ? 'Skills'
    : /\b(?:education|degree|university|college|school|study|studied)\b/i.test(query) ? 'Education'
      : /\b(?:project|projects)\b/i.test(query) ? 'Projects'
        : /\b(?:job|role|work|experience|employer|company)\b/i.test(query) ? 'Experience' : null;
  const expanded = new Set(queryWords);
  const synonymGroups = [
    ['skill', 'skills', 'technology', 'technologies', 'tools', 'stack'],
    ['project', 'projects', 'built', 'developed', 'created'],
    ['job', 'role', 'work', 'experience', 'employment'],
    ['result', 'results', 'impact', 'achievement', 'achievements', 'outcome'],
    ['education', 'degree', 'university', 'college', 'school', 'studied'],
  ];
  for (const group of synonymGroups) if (group.some((term) => expanded.has(term))) group.forEach((term) => expanded.add(term));
  const scored = facts.map((fact) => {
    const factWords = new Set(terms(fact.text));
    const matched = [...expanded].filter((word) => factWords.has(word));
    const score = matched.length + (desiredSection && fact.section === desiredSection ? 1.5 : 0) + (broadOverview ? factPriority(fact) * 0.1 : 0);
    return { fact, score, matched };
  }).sort((a, b) => b.score - a.score);
  const matches = scored.filter((item) => item.score > 0).slice(0, 3);
  if (!matches.length || broadOverview) return scored.slice(0, 3).map(({ fact }) => fact);
  return matches.map(({ fact }) => fact);
}

function replyAboutResume(facts, query) {
  const sources = retrieveFacts(facts, query);
  if (!sources.length) return { text: 'I couldn’t find enough readable detail in the resume to answer that. Try asking about a role, project, skill, or result.', sources: [] };
  const bestMatch = Math.max(...sources.map((fact) => terms(fact.text).filter((term) => terms(query).includes(term)).length));
  const noExactMatch = bestMatch === 0 && !/\b(?:about me|about myself|tell me about yourself|summary|overview|background)\b/i.test(query);
  return {
    text: noExactMatch ? 'I couldn’t find an exact match for that detail. These are the closest details I found in your resume:' : 'Here’s what I found in your resume:',
    sources: sources.map((fact) => ({ section: fact.section, text: fact.text })),
  };
}

app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({ ok: true }));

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
    const facts = extractFacts(text);
    if (!facts.length) facts.push({ text: text.slice(0, 350), section: 'Resume' });
    const questions = buildQuestions(facts);
    const id = randomUUID();
    const session = { questions, facts, filename, expiresAt: Date.now() + 30 * 60 * 1000 };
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
});

app.post('/api/chat', (req, res) => {
  const { sessionId, message } = req.body ?? {};
  const session = sessions.get(sessionId);
  if (session && session.expiresAt < Date.now()) sessions.delete(sessionId);
  const activeSession = sessions.get(sessionId);
  if (!activeSession) return res.status(404).json({ error: 'This practice session has expired. Upload your resume to start again.' });
  const query = String(message ?? '').trim();
  if (!query) return res.status(400).json({ error: 'Type a question about your resume first.' });
  const reply = replyAboutResume(activeSession.facts, query);
  res.json(reply);
});

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const distDir = path.resolve(currentDir, '../dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Recall server listening on http://localhost:${port}`));
