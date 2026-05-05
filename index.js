// parse-reviews.js
// Usage:
// node parse-reviews.js "/path/to/vocabulary"
//
// Output (папка dist/ рядом с index.js):
// - dist/reviews.json   -> все слова: { reviews, stage }
// - dist/due-words.json -> слова, которые пора повторять (с учётом Stage)
//
// В .md: секция заголовка «Stage» с числом (строка или пункт списка «- N»).
// 0 — первая стадия («только изучил»); дальше 1, 2, … Участвуют при stage >= 0; < 0 — выкл.
// Интервал до следующего повторения: если Stage задан — по стадии (N → как после N+1-го review);
// если секции нет — по числу дат в Reviews, как раньше.

const fs = require("fs/promises");
const path = require("path");

const DIST_DIR = path.join(__dirname, "dist");

const INTERVALS = [1, 3, 7, 14, 30, 60, 120, 180, 365];

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      files.push(...await walk(fullPath));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".md")) {
      files.push(fullPath);
    }
  }

  return files;
}

function parseReviews(content) {
  const lines = content.split(/\r?\n/);
  let inReviews = false;
  const reviews = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (/^#{1,6}\s*Reviews\s*:?\s*$/i.test(line)) {
      inReviews = true;
      continue;
    }

    if (inReviews && /^#{1,6}\s+/.test(line)) {
      break;
    }

    if (!inReviews) continue;

    const match = line.match(/^-\s+(.+?)\s*$/);
    if (match) {
      reviews.push(match[1]);
    }
  }

  return reviews;
}

function parseStage(content) {
  const lines = content.split(/\r?\n/);
  let inStage = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (/^#{1,6}\s*Stage\s*:?\s*$/i.test(line)) {
      inStage = true;
      continue;
    }

    if (inStage && /^#{1,6}\s+/.test(line)) {
      break;
    }

    if (!inStage || !line) continue;

    const bullet = line.match(/^-\s+(.+?)\s*$/);
    const candidate = bullet ? bullet[1] : line;
    const num = parseInt(String(candidate).trim(), 10);
    if (!Number.isNaN(num)) {
      return num;
    }
  }

  return null;
}

function isActiveStage(stage) {
  if (stage === null) return true;
  return stage >= 0;
}

function parseDate(dateStr) {
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(dateStr)) {
    const [dd, mm, yyyy] = dateStr.split(".");
    return new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(`${dateStr}T00:00:00`);
  }

  return null;
}

function addDays(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function getNextInterval(reviewCount) {
  const index = Math.min(reviewCount - 1, INTERVALS.length - 1);
  return INTERVALS[index];
}

function isWordDue(reviews, today, stage) {
  if (!reviews.length) return false;

  const parsedDates = reviews
    .map(parseDate)
    .filter(Boolean)
    .sort((a, b) => a - b);

  if (!parsedDates.length) return false;

  const lastReview = parsedDates[parsedDates.length - 1];
  const step =
    stage !== null ? stage + 1 : parsedDates.length;
  const nextInterval = getNextInterval(step);
  const nextReviewDate = addDays(lastReview, nextInterval);

  return nextReviewDate <= today;
}

async function main() {
  const inputDir = process.argv[2];

  if (!inputDir) {
    console.error('Usage: node parse-reviews.js "/path/to/vocabulary"');
    process.exit(1);
  }

  const mdFiles = await walk(inputDir);

  const allWords = {};
  const dueWords = [];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  for (const filePath of mdFiles) {
    const content = await fs.readFile(filePath, "utf8");
    const word = path.basename(filePath, ".md");
    const reviews = parseReviews(content);
    const stage = parseStage(content);

    allWords[word] = { reviews, stage };

    if (isActiveStage(stage) && isWordDue(reviews, today, stage)) {
      dueWords.push(word);
    }
  }

  dueWords.sort((a, b) => a.localeCompare(b));

  await fs.mkdir(DIST_DIR, { recursive: true });

  const reviewsPath = path.join(DIST_DIR, "reviews.json");
  const duePath = path.join(DIST_DIR, "due-words.json");

  await fs.writeFile(
    reviewsPath,
    JSON.stringify(allWords, null, 2),
    "utf8"
  );

  await fs.writeFile(
    duePath,
    JSON.stringify(dueWords, null, 2),
    "utf8"
  );

  console.log(`Parsed ${mdFiles.length} markdown files.`);
  console.log(`Saved: ${reviewsPath}`);
  console.log(`Saved: ${duePath}`);
  console.log(`Due words count: ${dueWords.length}`);
}

main().catch((error) => {
  console.error("Error:", error);
  process.exit(1);
});