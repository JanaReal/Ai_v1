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
  const generic = /^(?:experience|responsible|responsibilities|including|various|multiple|using|worked|work|team|teams|project|projects|support|supported|helped|assist|assisted|develop|design|implement|lead|managed|delivered|created|built|application|platform|solution|system|tool|tools|company|business|successfully|effectively|various|several|multiple|new|different|key|main)$/;
  return [...new Set(terms(text).filter((word) => !generic.test(word)))].slice(0, 12);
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

async function generateTopicPrompts(topics) {
  const generated = await openAIResponse(
    'You are conducting a friendly, realistic job interview. Write one spoken, open-ended interview question for each resume topic. Anchor it in the supplied fact, but do not quote the resume or say “your resume says”. Ask about the candidate’s own contribution, decisions, or impact. Keep each question short and natural; vary the wording. Do not make assumptions or invent details. Return one question for every topic ID.',
    { topics: topics.map(({ id, section, source }) => ({ id, section, resumeFact: source })) },
    'resume_topic_questions',
    { type: 'object', additionalProperties: false, properties: { questions: { type: 'array', items: { type: 'object', additionalProperties: false, properties: { id: { type: 'integer' }, prompt: { type: 'string' } }, required: ['id', 'prompt'] } } }, required: ['questions'] },
  );
  if (!generated?.questions) return topics;
  const promptById = new Map(generated.questions.map((item) => [item.id, item.prompt]));
  return topics.map((topic) => ({ ...topic, prompt: promptById.get(topic.id) || topic.prompt }));
}

function followUpFor(topic, answer) {
  const spokenAnswer = String(answer).replace(/\s+/g, ' ').trim();
  const quote = spokenAnswer.length > 105 ? `${spokenAnswer.slice(0, 102).trimEnd()}…` : spokenAnswer;
  const context = topic.section === 'Projects' ? 'this project' : topic.section === 'Experience' ? 'this role' : 'this experience';
  let prompt = `Staying with ${context}, what was the biggest challenge you faced, and how did you handle it?`;
  if (/\b(?:\d+\s?%|\$\s?\d|increased|reduced|improved|grew|saved)\b/i.test(topic.source)) prompt = `For this result, what was the most important thing you personally did to make it happen?`;
  else if (/\b(?:python|javascript|typescript|react|node(?:\.js)?|sql|aws|azure|figma|java|c\+\+|machine learning|excel)\b/i.test(topic.source)) prompt = `For this same work, what was one technical decision you made, and why?`;
  else if (/\b(?:collaborat|stakeholder|cross-functional|partnered|coordinat|team)\b/i.test(topic.source)) prompt = `For this same work, how did your contribution help the people you worked with?`;
  return `${quote ? `You mentioned “${quote}.” ` : ''}${prompt}`;
}

const synonymSets = [
  ['build', 'create', 'develop', 'implement', 'make', 'launch', 'ship'],
  ['improve', 'increase', 'raise', 'boost', 'optimize', 'strengthen', 'enhance'],
  ['reduce', 'lower', 'decrease', 'cut', 'minimize', 'save'],
  ['lead', 'manage', 'coordinate', 'own', 'drive', 'oversee'],
  ['team', 'colleague', 'peer', 'stakeholder', 'partner', 'collaborate'],
  ['customer', 'client', 'user', 'consumer'],
  ['application', 'app', 'platform', 'product', 'tool', 'system'],
  ['analyze', 'analysis', 'measure', 'track', 'evaluate', 'monitor'],
  ['problem', 'challenge', 'issue', 'obstacle'],
];

function evaluateLocally(topic, answer) {
  const answerTerms = new Set(terms(answer));
  const matched = topic.concepts.filter((concept) => answerTerms.has(concept) || synonymSets.some((group) => group.includes(concept) && group.some((word) => answerTerms.has(word))));
  const coverage = matched.length / Math.max(topic.concepts.length, 1);
  const rating = matched.length >= 2 || (matched.length === 1 && topic.concepts.length <= 5) ? 'correct' : matched.length ? 'partial' : 'incorrect';
  const detail = matched.length ? `I heard you mention ${matched.slice(0, 3).join(', ')}.` : 'I couldn’t match many of the key details by wording alone.';
  const note = rating === 'correct'
    ? `${detail} That lines up with the main details on your resume.`
    : rating === 'partial'
      ? `${detail} You’ve got part of it; the resume also mentions ${topic.concepts.filter((term) => !matched.includes(term)).slice(0, 3).join(', ') || 'the result shown below'}.`
      : `${detail} Your answer may still be right in different words; here’s the resume line to compare.`;
  return { rating, note, coverage };
}

function structuredText(response) {
  if (response.output_text) return response.output_text;
  return (response.output ?? []).flatMap((item) => item.content ?? []).filter((item) => item.type === 'output_text').map((item) => item.text).join('\n');
}

async function openAIResponse(instructions, input, schemaName, schema) {
  if (!process.env.OPENAI_API_KEY) return null;
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-6-luna',
        instructions,
        input: JSON.stringify(input),
        text: { format: { type: 'json_schema', name: schemaName, strict: true, schema } },
        max_output_tokens: 900,
        store: false,
      }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`OpenAI request failed (${response.status}).`);
    const result = await response.json();
    const output = structuredText(result).trim();
    if (!output || result.status === 'incomplete') throw new Error(`OpenAI returned an incomplete response (${result.status ?? 'empty'}).`);
    return JSON.parse(output);
  } catch (error) {
    console.error('AI reply unavailable; using resume matching:', error.message);
    return null;
  }
}

async function coachAnswer(session, topic, answer, turn, currentPrompt) {
  const local = evaluateLocally(topic, answer);
  const ai = await openAIResponse(
    'You are a skilled, friendly interviewer in a realistic mock interview. Speak naturally, as one person talking to another. First decide whether the candidate answered or is asking for clarification. If they ask a question, answer briefly and honestly, do not grade it, and rephrase the current interview question in followUp; this does not use up a turn. For an answer, judge its meaning, not exact keyword overlap. Accept reasonable paraphrases and explanations. On turn 1, briefly acknowledge one specific point from the answer, give at most one constructive suggestion if useful, then put exactly one natural follow-up about the SAME role or project in followUp. On turn 2, give concise, balanced feedback and one relevant fact or correction from the resume; do not ask another question. Do not say “That is correct” or “Not quite” mechanically. Do not invent facts about the candidate. Keep reply to 1–3 short sentences. Use only the supplied resume excerpt for claims about the candidate. Return intent as answer or clarification, and rating as correct, partial, or incorrect.',
    { topic, turn, question: currentPrompt || (turn === 1 ? topic.prompt : session.topicFollowUp || followUpFor(topic, session.topicAnswers?.[0] ?? '')), learnerAnswer: answer, previousAnswer: session.topicAnswers?.[0] ?? null, recentConversation: session.conversationHistory ?? [] },
    'answer_feedback',
    { type: 'object', additionalProperties: false, properties: { intent: { type: 'string', enum: ['answer', 'clarification'] }, rating: { type: 'string', enum: ['correct', 'partial', 'incorrect'] }, reply: { type: 'string' }, followUp: { type: 'string' } }, required: ['intent', 'rating', 'reply', 'followUp'] },
  );
  if (ai?.rating && ai?.reply) return { intent: ai.intent || 'answer', rating: ai.rating, note: ai.reply, followUp: ai.followUp };
  return { intent: 'answer', ...local, followUp: turn === 1 ? followUpFor(topic, answer) : '' };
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
    const questions = await generateTopicPrompts(buildQuestions(facts));
    const id = randomUUID();
    const session = { questions, facts, filename, topicAnswers: [], topicFollowUp: '', conversationHistory: [], expiresAt: Date.now() + 30 * 60 * 1000 };
    sessions.set(id, session);
    const expiryTimer = setTimeout(() => {
      if (sessions.get(id) === session) sessions.delete(id);
    }, 30 * 60 * 1000);
    expiryTimer.unref();
    res.json({ sessionId: id, filename, questionCount: questions.length, aiEnabled: Boolean(process.env.OPENAI_API_KEY), question: { ...questions[0], turn: 1 } });
  } catch (error) {
    console.error('Resume upload failed:', error.message);
    res.status(500).json({ error: 'I couldn’t read that resume. Please try another file.' });
  }
});

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

app.post('/api/answer', asyncRoute(async (req, res) => {
  const { sessionId, questionId, turn: rawTurn, answer: rawAnswer, prompt: currentPrompt } = req.body ?? {};
  const session = sessions.get(sessionId);
  if (session && session.expiresAt < Date.now()) sessions.delete(sessionId);
  const activeSession = sessions.get(sessionId);
  if (!activeSession) return res.status(404).json({ error: 'This practice session has expired. Upload your resume to start again.' });
  const topic = activeSession.questions.find((item) => item.id === Number(questionId));
  if (!topic) return res.status(404).json({ error: 'Question not found.' });
  const turn = Number(rawTurn);
  if (![1, 2].includes(turn)) return res.status(400).json({ error: 'The conversation turn is invalid.' });
  const answer = String(rawAnswer ?? '').trim();
  if (!answer) return res.status(400).json({ error: 'Write a short answer before sending.' });
  const evaluation = await coachAnswer(activeSession, topic, answer, turn, currentPrompt);
  activeSession.conversationHistory = [...(activeSession.conversationHistory ?? []),
    { role: 'user', content: answer },
    { role: 'assistant', content: evaluation.note },
  ].slice(-12);
  let nextQuestion;
  if (evaluation.intent === 'clarification') {
    nextQuestion = { ...topic, turn, prompt: evaluation.followUp || currentPrompt || topic.prompt };
    activeSession.topicFollowUp = nextQuestion.prompt;
  } else if (turn === 1) {
    activeSession.topicAnswers = [answer];
    nextQuestion = { ...topic, turn: 2, prompt: evaluation.followUp || followUpFor(topic, answer) };
    activeSession.topicFollowUp = nextQuestion.prompt;
  } else {
    activeSession.topicAnswers = [];
    activeSession.topicFollowUp = '';
    const nextTopic = activeSession.questions.find((item) => item.id === topic.id + 1) ?? null;
    nextQuestion = nextTopic ? { ...nextTopic, turn: 1 } : null;
    activeSession.currentTopicId = nextTopic?.id ?? null;
  }
  res.json({
    kind: evaluation.intent === 'clarification' ? 'clarification' : evaluation.rating,
    rating: evaluation.rating,
    knowledge: topic.source,
    nextQuestion,
    finished: !nextQuestion,
    note: evaluation.note,
  });
}));

app.use('/api', (error, _req, res, _next) => {
  console.error('API request failed:', error.message);
  if (res.headersSent) return;
  res.status(500).json({ error: 'The chat server hit a problem. Please try again; if it repeats, restart the server and check its terminal output.' });
});

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const distDir = path.resolve(currentDir, '../dist');
app.use(express.static(distDir));
app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));

const port = process.env.PORT || 3001;
app.listen(port, () => console.log(`Recall server listening on http://localhost:${port}`));
