import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export interface SearchHitSnippet {
  text: string;
  isHighlighted: boolean;
}

export interface SearchResultSnippet {
  snippets: SearchHitSnippet[][];
  source: "title" | "orgName" | "content";
}

const CONTEXT_WORDS_BEFORE = 5;
const CONTEXT_WORDS_AFTER = 10;
const MAX_SNIPPETS_PER_DOC = 3;

const SENTENCE_BOUNDARIES = ['.', '!', '?', '。', '！', '？', '；', ';', '\n', '\r'];
const PARAGRAPH_BOUNDARIES = ['\n\n', '\r\n\r\n', '\r\r'];

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitIntoWordsAndWhitespace(text: string): string[] {
  return text.split(/(\s+)/).filter(Boolean);
}

function splitIntoSentences(text: string): string[] {
  const sentences: string[] = [];
  let current = '';
  
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    current += char;
    
    if (SENTENCE_BOUNDARIES.includes(char)) {
      if (current.trim()) {
        sentences.push(current);
      }
      current = '';
    }
  }
  
  if (current.trim()) {
    sentences.push(current);
  }
  
  return sentences;
}

function findNearestSentenceBoundary(
  text: string,
  startIndex: number,
  direction: 'forward' | 'backward'
): number {
  if (direction === 'backward') {
    for (let i = startIndex; i >= 0; i--) {
      if (SENTENCE_BOUNDARIES.includes(text[i])) {
        return i + 1;
      }
    }
    return 0;
  } else {
    for (let i = startIndex; i < text.length; i++) {
      if (SENTENCE_BOUNDARIES.includes(text[i])) {
        return i;
      }
    }
    return text.length;
  }
}

function normalizeTextForSearch(text: string): string {
  return text
    .replace(/[#*`\[\]()\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildKeywordPattern(keywords: string[], useWordBoundary: boolean = false): string {
  if (useWordBoundary) {
    return keywords.map(k => `\\b${escapeRegExp(k)}\\b`).join("|");
  }
  return keywords.map(k => `(${escapeRegExp(k)})`).join("|");
}

interface TextMatch {
  index: number;
  length: number;
  matchedText: string;
}

function findAllMatches(text: string, pattern: string): TextMatch[] {
  const matches: TextMatch[] = [];
  const regex = new RegExp(pattern, "gi");
  let match;
  
  while ((match = regex.exec(text)) !== null) {
    matches.push({
      index: match.index,
      length: match[0].length,
      matchedText: match[0],
    });
  }
  
  return matches;
}

export function extractHitSnippets(
  content: string,
  keyword: string,
  maxSnippets: number = MAX_SNIPPETS_PER_DOC,
  useWordBoundary: boolean = false
): SearchHitSnippet[][] {
  if (!keyword.trim() || !content) {
    return [];
  }

  const keywords = keyword.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) {
    return [];
  }

  const pattern = buildKeywordPattern(keywords, useWordBoundary);
  const matches = findAllMatches(content, pattern);
  
  if (matches.length === 0) {
    return [];
  }

  const results: SearchHitSnippet[][] = [];
  const usedRanges: [number, number][] = [];

  for (const match of matches) {
    if (results.length >= maxSnippets) break;

    const isOverlapping = usedRanges.some(([start, end]) => 
      !(match.index + match.length <= start || match.index >= end)
    );
    
    if (isOverlapping) continue;

    let snippetStart = Math.max(0, match.index - 50);
    let snippetEnd = Math.min(content.length, match.index + match.length + 100);

    snippetStart = findNearestSentenceBoundary(content, snippetStart, 'forward');
    snippetEnd = findNearestSentenceBoundary(content, snippetEnd, 'backward') + 1;

    if (snippetEnd - snippetStart < 20) {
      snippetStart = Math.max(0, match.index - 50);
      snippetEnd = Math.min(content.length, match.index + match.length + 100);
    }

    usedRanges.push([snippetStart, snippetEnd]);

    const snippetText = content.slice(snippetStart, snippetEnd);

    const highlightedSnippet = createHighlightedParts(snippetText, pattern);

    if (highlightedSnippet.length > 0) {
      results.push(highlightedSnippet);
    }
  }

  return results;
}

function createHighlightedParts(text: string, pattern: string): SearchHitSnippet[] {
  const parts: SearchHitSnippet[] = [];
  const matches = findAllMatches(text, pattern);
  
  if (matches.length === 0) {
    return [{ text, isHighlighted: false }];
  }

  let lastIndex = 0;
  
  for (const match of matches) {
    if (match.index > lastIndex) {
      parts.push({
        text: text.slice(lastIndex, match.index),
        isHighlighted: false,
      });
    }
    parts.push({
      text: match.matchedText,
      isHighlighted: true,
    });
    lastIndex = match.index + match.length;
  }

  if (lastIndex < text.length) {
    parts.push({
      text: text.slice(lastIndex),
      isHighlighted: false,
    });
  }

  return parts;
}

export function highlightText(
  text: string,
  keyword: string
): SearchHitSnippet[] {
  if (!keyword.trim() || !text) {
    return [{ text, isHighlighted: false }];
  }

  const keywords = keyword.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) {
    return [{ text, isHighlighted: false }];
  }

  const pattern = buildKeywordPattern(keywords, false);
  return createHighlightedParts(text, pattern);
}

export interface RepositorySearchContext {
  orgName: string;
  repoName: string;
  sourceLocation?: string;
  primaryLanguage?: string;
}

export function generateRepositorySearchSnippets(
  repo: RepositorySearchContext,
  keyword: string
): SearchHitSnippet[][] {
  if (!keyword.trim()) {
    return [];
  }

  const snippets: SearchHitSnippet[][] = [];
  const keywords = keyword.trim().split(/\s+/).filter(Boolean);
  
  if (keywords.length === 0) {
    return [];
  }

  const pattern = buildKeywordPattern(keywords, false);

  const fieldsToCheck: { value: string; label: string }[] = [
    { value: `${repo.orgName}/${repo.repoName}`, label: "名称" },
  ];

  if (repo.sourceLocation) {
    fieldsToCheck.push({ value: repo.sourceLocation, label: "来源" });
  }

  if (repo.primaryLanguage) {
    fieldsToCheck.push({ value: repo.primaryLanguage, label: "语言" });
  }

  for (const field of fieldsToCheck) {
    if (!field.value) continue;

    const matches = findAllMatches(field.value, pattern);

    if (matches.length > 0) {
      const snippetParts = createHighlightedParts(field.value, pattern);
      snippets.push(snippetParts);
    }
  }

  return snippets;
}
