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

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function splitIntoWords(text: string): string[] {
  return text.split(/(\s+)/).filter(Boolean);
}

function normalizeTextForSearch(text: string): string {
  return text
    .replace(/[#*`\[\]()\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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

  const normalizedContent = normalizeTextForSearch(content);
  const keywords = keyword.trim().split(/\s+/).filter(Boolean);
  
  if (keywords.length === 0) {
    return [];
  }

  const pattern = useWordBoundary 
    ? keywords.map(k => `\\b${escapeRegExp(k)}\\b`).join("|")
    : keywords.map(k => `(${escapeRegExp(k)})`).join("|");
  const regex = new RegExp(pattern, "gi");
  
  const words = splitIntoWords(normalizedContent);
  const results: SearchHitSnippet[][] = [];
  const usedRanges: [number, number][] = [];

  let match;
  const matches: { index: number; length: number }[] = [];
  
  while ((match = regex.exec(normalizedContent)) !== null) {
    matches.push({ index: match.index, length: match[0].length });
  }

  for (const match of matches) {
    if (results.length >= maxSnippets) break;

    let charCount = 0;
    let matchStartWordIndex = -1;
    let matchEndWordIndex = -1;

    for (let i = 0; i < words.length; i++) {
      const wordStart = charCount;
      const wordEnd = charCount + words[i].length;
      
      if (match.index >= wordStart && match.index < wordEnd) {
        matchStartWordIndex = i;
      }
      if (match.index + match.length > wordStart && match.index + match.length <= wordEnd) {
        matchEndWordIndex = i;
      }
      
      charCount = wordEnd;
    }

    if (matchStartWordIndex === -1) continue;
    if (matchEndWordIndex === -1) matchEndWordIndex = matchStartWordIndex;

    const isOverlapping = usedRanges.some(([start, end]) => 
      !(matchEndWordIndex < start || matchStartWordIndex > end)
    );
    
    if (isOverlapping) continue;

    const snippetStart = Math.max(0, matchStartWordIndex - CONTEXT_WORDS_BEFORE);
    const snippetEnd = Math.min(words.length - 1, matchEndWordIndex + CONTEXT_WORDS_AFTER);

    usedRanges.push([snippetStart, snippetEnd]);

    const snippetWords = words.slice(snippetStart, snippetEnd + 1);
    const snippetText = snippetWords.join("");

    const highlightedSnippet: SearchHitSnippet[] = [];
    let lastIndex = 0;

    const snippetRegex = new RegExp(pattern, "gi");
    let snippetMatch;

    while ((snippetMatch = snippetRegex.exec(snippetText)) !== null) {
      if (snippetMatch.index > lastIndex) {
        highlightedSnippet.push({
          text: snippetText.slice(lastIndex, snippetMatch.index),
          isHighlighted: false,
        });
      }
      highlightedSnippet.push({
        text: snippetMatch[0],
        isHighlighted: true,
      });
      lastIndex = snippetMatch.index + snippetMatch[0].length;
    }

    if (lastIndex < snippetText.length) {
      highlightedSnippet.push({
        text: snippetText.slice(lastIndex),
        isHighlighted: false,
      });
    }

    if (highlightedSnippet.length > 0) {
      results.push(highlightedSnippet);
    }
  }

  return results;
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

  const pattern = keywords.map(k => `(${escapeRegExp(k)})`).join("|");
  const regex = new RegExp(pattern, "gi");

  const parts: SearchHitSnippet[] = [];
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({
        text: text.slice(lastIndex, match.index),
        isHighlighted: false,
      });
    }
    parts.push({
      text: match[0],
      isHighlighted: true,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({
      text: text.slice(lastIndex),
      isHighlighted: false,
    });
  }

  return parts;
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

  const pattern = keywords.map(k => `(${escapeRegExp(k)})`).join("|");
  const regex = new RegExp(pattern, "gi");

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

    const fieldMatches: { index: number; length: number }[] = [];
    let match;
    
    regex.lastIndex = 0;
    while ((match = regex.exec(field.value)) !== null) {
      fieldMatches.push({ index: match.index, length: match[0].length });
    }

    if (fieldMatches.length > 0) {
      const snippetParts: SearchHitSnippet[] = [];
      let lastIndex = 0;

      for (const m of fieldMatches) {
        if (m.index > lastIndex) {
          snippetParts.push({
            text: field.value.slice(lastIndex, m.index),
            isHighlighted: false,
          });
        }
        snippetParts.push({
          text: field.value.slice(m.index, m.index + m.length),
          isHighlighted: true,
        });
        lastIndex = m.index + m.length;
      }

      if (lastIndex < field.value.length) {
        snippetParts.push({
          text: field.value.slice(lastIndex),
          isHighlighted: false,
        });
      }

      snippets.push(snippetParts);
    }
  }

  return snippets;
}
