

export interface NovelIdea {
  premise: string;
}

export enum ChapterStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  GENERATING = 'GENERATING',
}

export interface ChapterOutline {
  chapterNumber: number;
  title: string;
  summary: string; // Summary of the entire chapter
  keyEvents: string[];
  wordCountTarget?: string; // e.g., "3000 words"
  cliffhanger: string; // NEW: Instruction for the cliffhanger at the end of the chapter
}

export interface Chapter {
  chapterNumber: number;
  title: string;
  content: string; // Full content of the chapter
  status: ChapterStatus;
  wordCount?: number;
}

export interface NovelMetadata {
  title: string;
  logline: string;
  characters: { name: string; description: string }[];
  setting: string;
  subplots: string[];
  totalChaptersCount?: number; // New: Total number of chapters suggested (min 35)
  wordsPerChapterTarget?: string; // New: e.g., "3000 palabras"
  chapterOutlines: ChapterOutline[];
}

export interface GeneratedNovel {
  metadata: NovelMetadata;
  chapters: Chapter[];
}

export interface ReferenceDocument {
  id: string; // Unique ID for keying in React
  name: string;
  mimeType: string;
  content: string; // Base64 string for binary, raw text for text files
  type: 'text' | 'binary'; // To distinguish how to send to Gemini
}

// NEW: Enums for Narrator Type and Narrative Technique
export enum NarratorType {
  NONE = 'Ninguno',
  FIRST_PERSON_PROTAGONIST = 'Primera persona (protagonista)',
  FIRST_PERSON_WITNESS = 'Primera persona (testigo)',
  THIRD_PERSON_OMNISCIENT = 'Tercera persona (omnisciente)',
  THIRD_PERSON_LIMITED = 'Tercera persona (limitada)',
  SECOND_PERSON = 'Segunda persona',
}

export enum NarrativeTechnique {
  NONE = 'Ninguna',
  STREAM_OF_CONSCIOUSNESS = 'Flujo de conciencia',
  FLASHBACK = 'Flashback',
  FORESHADOWING = 'Anticipación',
  EPISTOLARY = 'Epistolar (cartas, diarios)',
  DIALOGUE_HEAVY = 'Predominio del diálogo',
  DESCRIPTIVE = 'Altamente descriptiva',
  LINEAR_CHRONOLOGICAL = 'Lineal (cronológico)',
  NON_LINEAR = 'No lineal',
}

// NEW: Interface for Author Style Preferences
export interface AuthorStylePreference {
  id: string; // Unique ID
  authorName: string;
}

// NEW: Interface for saved novel draft data
export interface SavedNovelState {
  id: string; // Unique ID for this saved draft
  timestamp: number; // For sorting and display
  novelTitle: string; // For display in modal
  savedData: {
    novelIdea: string;
    novelMetadata: NovelMetadata | null;
    chapters: Chapter[];
    currentChapterIndex: number;
    referenceDocuments: ReferenceDocument[];
    authorStylePreferences: AuthorStylePreference[]; // Reintroduced
    isStyleApproved: boolean;
    isOutlineApproved: boolean;
    expandedChapterNumbers: number[]; // Store as array for serialization
    selectedNarratorType: NarratorType; // NEW: Save narrator type
    selectedNarrativeTechnique: NarrativeTechnique; // NEW: Save narrative technique
  };
}

// NEW: Interface for saved novel draft metadata (for quick listing)
export interface SavedNovelMeta {
  id: string;
  timestamp: number;
  novelTitle: string;
}