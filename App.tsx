import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { generateNovelOutline, generateChapterContent, checkConsistency, generateStyleSample, summarizeYoutubeVideo } from './services/geminiService';
import { NovelIdea, NovelMetadata, Chapter, ChapterOutline, ChapterStatus, GeneratedNovel, ReferenceDocument, SavedNovelState, SavedNovelMeta, NarratorType, NarrativeTechnique, AuthorStylePreference } from './types';
import ProgressBar from './components/ProgressBar'; // Import ProgressBar
import MarkdownViewer from './components/MarkdownViewer';


// Function to convert ArrayBuffer to Base64 string
const arrayBufferToBase64 = (buffer: ArrayBuffer): string => {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

// Utility to check if a string is a YouTube URL
const isYouTubeUrl = (url: string): boolean => {
  const youtubeRegex = /^(?:https?:\/\/)?(?:www\.)?(?:m\.)?(?:youtube\.com|youtu\.be)\/(?:watch\?v=|embed\/|v\/|)([\w-]{11})(?:\S+)?$/;
  return youtubeRegex.test(url);
};

const App: React.FC = () => {
  const [novelIdea, setNovelIdea] = useState<string>('');
  const [novelMetadata, setNovelMetadata] = useState<NovelMetadata | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [currentChapterIndex, setCurrentChapterIndex] = useState<number>(0);
  const [activeOperation, setActiveOperation] = useState<{ name: string; progress: number; } | null>(null); // Unified loading state
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string>(''); // For chapter feedback
  const [showFeedbackModal, setShowFeedbackModal] = useState<boolean>(false);
  const [referenceDocuments, setReferenceDocuments] = useState<ReferenceDocument[]>([]);
  const [consistencyReport, setConsistencyReport] = useState<string | null>(null);
  const [showConsistencyReportModal, setShowConsistencyReportModal] = useState<boolean>(false);
  const [expandedChapterNumbers, setExpandedChapterNumbers] = useState<Set<number>>(() => new Set());
  const [styleSampleResult, setStyleSampleResult] = useState<{ sample: string; styleExplanation: string; } | null>(null);
  const [showStyleSampleModal, setShowStyleSampleModal] = useState<boolean>(false);
  const [isStyleApproved, setIsStyleApproved] = useState<boolean>(false);

  // Reintroduced: Author Style Preferences
  const [authorStylePreferences, setAuthorStylePreferences] = useState<AuthorStylePreference[]>([
    { id: '1', authorName: 'Jorge Luis Borges' },
    { id: '2', authorName: 'Julio Cortázar' },
    { id: '3', authorName: 'Gabriel García Márquez' },
  ]);
  const [newAuthorName, setNewAuthorName] = useState<string>('');

  const [styleFeedback, setStyleFeedback] = useState<string>('');

  const [selectedNarratorType, setSelectedNarratorType] = useState<NarratorType>(NarratorType.NONE);
  const [selectedNarrativeTechnique, setSelectedNarrativeTechnique] = useState<NarrativeTechnique>(NarrativeTechnique.NONE);

  const [isOutlineApproved, setIsOutlineApproved] = useState<boolean>(false); // Outline approval state
  const [showOutlineReviewModal, setShowOutlineReviewModal] = useState<boolean>(false); // Outline review modal
  const [outlineFeedback, setOutlineFeedback] = useState<string>(''); // Outline feedback
  const [showOutlineFeedbackModal, setShowOutlineFeedbackModal] = useState<boolean>(false); // Outline feedback modal

  const [savedDraftsMeta, setSavedDraftsMeta] = useState<SavedNovelMeta[]>([]);
  const [showLoadDraftModal, setShowLoadDraftModal] = useState<boolean>(false);

  const MAX_REFERENCE_DOCS = 5;

  // Derive if all chapters are approved
  const allChaptersApproved = useMemo(() => {
    if (!novelMetadata || chapters.length === 0) return false;
    // Check if the number of generated chapters matches the outline
    if (chapters.length !== novelMetadata.chapterOutlines.length) return false;

    return chapters.every(chapter => chapter.status === ChapterStatus.APPROVED);
  }, [novelMetadata, chapters]);

  // NEW: Effect to load saved draft metadata on component mount
  useEffect(() => {
    try {
      const storedMeta = localStorage.getItem('narrativeForge_drafts_meta');
      if (storedMeta) {
        const parsedMeta: SavedNovelMeta[] = JSON.parse(storedMeta);
        setSavedDraftsMeta(parsedMeta.sort((a, b) => b.timestamp - a.timestamp)); // Sort by newest first
      }
    } catch (e) {
      console.error("Error loading drafts metadata from localStorage:", e);
      setError("Error al cargar la lista de borradores guardados.");
    }
  }, []);


  const generateCurrentChapter = useCallback(async (
    currentChapterOutline: ChapterOutline,
    userFeedback: string = '',
    isBulkOperation: boolean = false // NEW parameter
  ) => {
    // Only set activeOperation if this is not a bulk operation (which manages its own)
    if (!isBulkOperation) {
      setActiveOperation({ name: `Generando Capítulo ${currentChapterOutline.chapterNumber}...`, progress: 0 });
    }
    setError(null);

    // Collect content of all previously approved chapters up to this point
    const previousChaptersContent: string[] = chapters
        .filter(chapter => chapter.chapterNumber < currentChapterOutline.chapterNumber && chapter.status === ChapterStatus.APPROVED)
        .map(chapter => chapter.content);


    try {
      setChapters((prevChapters) => {
        let chapterToUpdate = prevChapters.find(c => c.chapterNumber === currentChapterOutline.chapterNumber);

        if (!chapterToUpdate) {
          // If chapter doesn't exist yet, create it
          chapterToUpdate = {
            chapterNumber: currentChapterOutline.chapterNumber,
            title: currentChapterOutline.title,
            content: '',
            status: ChapterStatus.GENERATING
          };
          // Add this new chapter to the prevChapters
          prevChapters = [...prevChapters, chapterToUpdate].sort((a,b) => a.chapterNumber - b.chapterNumber);
        } else {
          // If chapter exists, update its status
          chapterToUpdate = { ...chapterToUpdate, status: ChapterStatus.GENERATING };
          prevChapters = prevChapters.map(c => c.chapterNumber === chapterToUpdate!.chapterNumber ? chapterToUpdate! : c);
        }

        return prevChapters;
      });

      // Simulate progress after starting API call
      if (!isBulkOperation) {
        setActiveOperation(prev => prev ? { ...prev, progress: 20 } : null);
      }

      const chapterContent = await generateChapterContent(
        novelMetadata!,
        currentChapterOutline,
        previousChaptersContent,
        authorStylePreferences, // Reintroduced
        selectedNarratorType,
        selectedNarrativeTechnique,
        referenceDocuments,
        userFeedback
      );

      const wordCount = chapterContent.split(/\s+/).filter(word => word.length > 0).length;

      setChapters((prevChapters) =>
        prevChapters.map((chapter) =>
          chapter.chapterNumber === currentChapterOutline.chapterNumber
            ? { ...chapter, content: chapterContent, status: ChapterStatus.PENDING, wordCount }
            : chapter
        )
      );
      setConsistencyReport(null); // Clear reports on chapter generation/change
    } catch (err) {
      setError(`Error al generar el Capítulo ${currentChapterOutline.chapterNumber}: ${err instanceof Error ? err.message : String(err)}`);
      setChapters((prevChapters) =>
        prevChapters.map((chapter) =>
          chapter.chapterNumber === currentChapterOutline.chapterNumber
            ? { ...chapter, status: ChapterStatus.REJECTED, content: `Error: ${err instanceof Error ? err.message : String(err)}` } // Show error in content
            : chapter
        )
      );
      setConsistencyReport(null); // Clear reports on error
      throw err; // Re-throw the error so generateAllChapters can catch it and stop.
    } finally {
      if (!isBulkOperation) {
        setActiveOperation(null);
      }
    }
  }, [chapters, novelMetadata, referenceDocuments, authorStylePreferences, selectedNarratorType, selectedNarrativeTechnique]); // Reintroduced authorStylePreferences as dependency

  // Check consistency function
  const handleCheckConsistency = useCallback(async () => {
    setActiveOperation({ name: 'Verificando consistencia...', progress: 0 });
    setError(null);
    setConsistencyReport(null); // Clear previous report before generating a new one
    try {
      // Collect all chapters that are approved
      const allApprovedChapters: Chapter[] = chapters.filter(chapter => chapter.status === ChapterStatus.APPROVED);

      if (allApprovedChapters.length === 0) {
        setActiveOperation(null);
        return;
      }
      setActiveOperation(prev => prev ? { ...prev, progress: 20 } : null); // Simulate initial progress
      const report = await checkConsistency(novelMetadata!, allApprovedChapters);
      setConsistencyReport(report);
      setShowConsistencyReportModal(true);
    } catch (err) {
      setError(`Error al verificar la consistencia: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActiveOperation(null);
    }
  }, [chapters, novelMetadata]);

  // Effect to trigger automatic consistency checks
  useEffect(() => {
    // Clear reports if not all chapters are approved, or if metadata is null, or if outline is not approved
    if (!allChaptersApproved || !novelMetadata || !isOutlineApproved) {
      setConsistencyReport(null);
    }

    // Trigger checks only if all chapters are approved and reports haven't been generated yet for this state
    if (allChaptersApproved && novelMetadata && isOutlineApproved) {
      // Check if any operation is active before triggering consistency check
      if (!consistencyReport && !activeOperation) {
        console.log("Activando chequeo de consistencia automático...");
        handleCheckConsistency();
      }
    }
  }, [allChaptersApproved, novelMetadata, isOutlineApproved, chapters, activeOperation, consistencyReport, handleCheckConsistency]); // Dependencies to re-evaluate when chapter status or reports change


  const handleIdeaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNovelIdea(e.target.value);
    setIsStyleApproved(false); // Reset style approval if idea changes
    setNovelMetadata(null); // Reset outline and its approval
    setIsOutlineApproved(false);
    setConsistencyReport(null); // Clear reports
    // setAuthorStylePreferences([]); // Reintroduced: Reset author styles - REMOVED, now uses default list
  };

  // Helper to reset states related to style/outline if core parameters change
  const resetStyleAndOutlineStates = useCallback(() => {
    setIsStyleApproved(false);
    setNovelMetadata(null);
    setIsOutlineApproved(false);
    setConsistencyReport(null);
    // setAuthorStylePreferences([]); // Reintroduced: Reset author styles - REMOVED, now uses default list
  }, []);

  const handleNarratorTypeChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedNarratorType(e.target.value as NarratorType);
    resetStyleAndOutlineStates();
  }, [resetStyleAndOutlineStates]);

  const handleNarrativeTechniqueChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedNarrativeTechnique(e.target.value as NarrativeTechnique);
    resetStyleAndOutlineStates();
  }, [resetStyleAndOutlineStates]);


  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;

    // Explicitly type `files` as File[] to resolve 'Property does not exist on type unknown' errors
    const files: File[] = Array.from(e.target.files);
    if (referenceDocuments.length + files.length > MAX_REFERENCE_DOCS) {
      alert(`Solo podés subir un máximo de ${MAX_REFERENCE_DOCS} documentos de referencia.`);
      e.target.value = ''; // Clear the input
      return;
    }

    setActiveOperation({ name: 'Subiendo documentos de referencia...', progress: 0 });
    setError(null);
    try {
      const newDocs: ReferenceDocument[] = [];
      for (const file of files) {
        console.log(`Processing file: ${file.name}, MIME Type: ${file.type}`);
        const fileNameLower = file.name.toLowerCase();

        // Check for binary formats (PDF, DOCX) by MIME type or extension
        if (
          file.type === 'application/pdf' ||
          file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
          fileNameLower.endsWith('.pdf') ||
          fileNameLower.endsWith('.docx')
        ) {
          const buffer = await file.arrayBuffer();
          const base64Content = arrayBufferToBase64(buffer);
          newDocs.push({
            id: crypto.randomUUID(),
            name: file.name,
            mimeType: file.type, // Keep original MIME type if available
            content: base64Content,
            type: 'binary',
          });
        }
        // Check for text formats (Markdown, TXT) by MIME type or extension
        else if (
          file.type === 'text/markdown' ||
          file.type === 'text/plain' ||
          fileNameLower.endsWith('.md') ||
          fileNameLower.endsWith('.txt')
        ) {
          const textContent = await file.text();
          newDocs.push({
            id: crypto.randomUUID(),
            name: file.name,
            mimeType: file.type, // Keep original MIME type if available
            content: textContent,
            type: 'text',
          });
        } else {
          alert(`Formato de archivo no soportado: ${file.name} (Tipo detectado: ${file.type}). Solo se aceptan PDF, Markdown (.md), DOCX y TXT.`);
        }
      }
      setActiveOperation(prev => prev ? { ...prev, progress: 50 } : null); // Simulate progress
      setReferenceDocuments((prev) => [...prev, ...newDocs]);
      resetStyleAndOutlineStates(); // Reset if reference docs change
    } catch (err) {
      setError(`Error al leer el archivo: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActiveOperation(null);
      e.target.value = ''; // Clear the input
    }
  };

  const removeReferenceDocument = useCallback((id: string) => {
    setReferenceDocuments((prev) => prev.filter((doc) => doc.id !== id));
    resetStyleAndOutlineStates(); // Reset if reference docs change
  }, [resetStyleAndOutlineStates]);

  // Reintroduced: Author style handlers
  const handleAddAuthorStyle = useCallback(() => {
    if (newAuthorName.trim() && !authorStylePreferences.some(p => p.authorName.toLowerCase() === newAuthorName.trim().toLowerCase())) {
      setAuthorStylePreferences(prev => [...prev, { id: crypto.randomUUID(), authorName: newAuthorName.trim() }]);
      setNewAuthorName('');
      resetStyleAndOutlineStates(); // Reset style/outline if author styles change
    } else if (newAuthorName.trim()) {
      alert('Este autor ya ha sido agregado o el nombre está vacío.');
    }
  }, [newAuthorName, authorStylePreferences, resetStyleAndOutlineStates]);

  const handleRemoveAuthorStyle = useCallback((id: string) => {
    setAuthorStylePreferences(prev => prev.filter(p => p.id !== id));
    resetStyleAndOutlineStates(); // Reset style/outline if author styles change
  }, [resetStyleAndOutlineStates]);


  const handleGenerateStyleSample = useCallback(async (feedbackOverride: string = '') => { // NEW: Added feedbackOverride parameter
    setActiveOperation({ name: 'Evaluando estilo...', progress: 0 });
    setError(null);
    setStyleSampleResult(null); // Clear previous result
    let effectiveNovelIdea = novelIdea.trim();

    if (isYouTubeUrl(effectiveNovelIdea)) {
      setActiveOperation(prev => ({ ...prev!, name: 'Procesando URL de YouTube...', progress: prev!.progress }));
      try {
        effectiveNovelIdea = await summarizeYoutubeVideo(effectiveNovelIdea);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setActiveOperation(null);
        return; // Stop processing if YouTube summary fails
      } finally {
        setActiveOperation(prev => prev ? { ...prev, name: 'Evaluando estilo...', progress: prev!.progress } : null); // Revert name
      }
    }

    try {
      setActiveOperation(prev => prev ? { ...prev, progress: 20 } : null); // Simulate initial progress
      // NEW: Pass new parameters to generateStyleSample
      const result = await generateStyleSample(
        effectiveNovelIdea,
        referenceDocuments,
        authorStylePreferences, // Reintroduced
        selectedNarratorType, // NEW
        selectedNarrativeTechnique, // NEW
        feedbackOverride
      );
      setStyleSampleResult(result); // NEW: Set the full result object
      setShowStyleSampleModal(true);
      setStyleFeedback(''); // Clear feedback after successful generation
    } catch (err) {
      setError(`Error al generar muestra de estilo: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActiveOperation(null);
    }
  }, [novelIdea, referenceDocuments, authorStylePreferences, selectedNarratorType, selectedNarrativeTechnique]); // Reintroduced authorStylePreferences dependency

  const handleApproveStyle = useCallback(() => {
    setIsStyleApproved(true);
    setShowStyleSampleModal(false);
    setStyleFeedback(''); // Clear feedback on close
  }, []);

  const handleCloseStyleModal = useCallback(() => { // NEW: Function to just close the modal
    setShowStyleSampleModal(false);
    setStyleFeedback(''); // Clear feedback on close
  }, []);

  const handleRegenerateStyleWithFeedback = useCallback(() => { // NEW: Function to regenerate with feedback
    if (!styleFeedback.trim()) {
      alert('Por favor, ingresa tu feedback para regenerar la muestra de estilo.');
      return;
    }
    handleGenerateStyleSample(styleFeedback); // Call generate function with feedback
    // The feedback will be cleared by handleGenerateStyleSample after a successful generation.
  }, [handleGenerateStyleSample, styleFeedback]);


  const startNovelGeneration = useCallback(async (idea: string, feedback: string = '') => {
    setActiveOperation({ name: 'Generando esbozo de novela...', progress: 0 });
    setError(null);
    let effectiveNovelIdea = idea.trim();

    if (isYouTubeUrl(effectiveNovelIdea)) {
      setActiveOperation(prev => ({ ...prev!, name: 'Procesando URL de YouTube...', progress: prev!.progress }));
      try {
        effectiveNovelIdea = await summarizeYoutubeVideo(effectiveNovelIdea);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setActiveOperation(null);
        return; // Stop processing if YouTube summary fails
      } finally {
        setActiveOperation(prev => prev ? { ...prev, name: 'Generando esbozo de novela...', progress: prev!.progress } : null); // Revert name
      }
    }

    try {
      setActiveOperation(prev => prev ? { ...prev, progress: 20 } : null); // Simulate initial progress
      // NEW: Pass new parameters to generateNovelOutline
      const metadata = await generateNovelOutline(
        effectiveNovelIdea,
        referenceDocuments,
        authorStylePreferences, // Reintroduced
        selectedNarratorType, // NEW
        selectedNarrativeTechnique, // NEW
        feedback
      );
      setNovelMetadata(metadata);
      setIsOutlineApproved(false); // Outline needs to be approved
      setShowOutlineReviewModal(true); // Show outline review modal
      setChapters([]); // Reset chapters for a new novel
      setCurrentChapterIndex(0); // Start from the first chapter
      setExpandedChapterNumbers(() => new Set()); // Reset expanded chapters
      setConsistencyReport(null); // Clear reports for new novel
      console.log('Novel Metadata:', metadata);
    } catch (err) {
      setError(`Error al generar el esquema de la novela: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActiveOperation(null);
    }
  }, [referenceDocuments, authorStylePreferences, selectedNarratorType, selectedNarrativeTechnique]); // Reintroduced authorStylePreferences dependency

  const handleApproveOutline = useCallback(() => {
    setIsOutlineApproved(true);
    setShowOutlineReviewModal(false);
    setChapters([]); // Ensure chapters are empty to start fresh
    setCurrentChapterIndex(0); // Ensure chapter generation starts from 0
  }, []);

  const handleRequestOutlineChanges = useCallback(() => {
    setShowOutlineReviewModal(false);
    setShowOutlineFeedbackModal(true);
  }, []);

  const handleModifyOutlineWithFeedback = useCallback(() => {
    if (!outlineFeedback.trim()) {
      alert('Por favor, ingresa tu feedback para regenerar el esquema.');
      return;
    }
    setNovelMetadata(null); // Clear current outline to re-generate
    setIsOutlineApproved(false); // Reset approval
    setShowOutlineFeedbackModal(false);
    startNovelGeneration(novelIdea, outlineFeedback); // Regenerate with feedback
    setOutlineFeedback(''); // Clear feedback after use
  }, [novelIdea, outlineFeedback, startNovelGeneration]);

  // Effect to trigger chapter generation once metadata is available AND outline is approved
  useEffect(() => {
    // Only auto-generate if NO other bulk operation is active
    if (!activeOperation && novelMetadata && isOutlineApproved && novelMetadata.chapterOutlines.length > 0) {
      const currentChapterOutline = novelMetadata.chapterOutlines[currentChapterIndex];
      if (!currentChapterOutline) { // All chapters are done
        console.log("Todos los capítulos han sido generados o están en revisión.");
        return;
      }

      // Expand the current chapter for visibility
      setExpandedChapterNumbers(prev => new Set(prev).add(currentChapterOutline.chapterNumber));

      const existingChapter = chapters.find(c => c.chapterNumber === currentChapterOutline.chapterNumber);

      // Only generate if chapter doesn't exist or is in a state that needs regeneration
      if (!existingChapter || (existingChapter.status !== ChapterStatus.GENERATING && existingChapter.status !== ChapterStatus.APPROVED && existingChapter.status !== ChapterStatus.PENDING)) {
        console.log(`Generando automáticamente Capítulo ${currentChapterOutline.chapterNumber}...`);
        generateCurrentChapter(currentChapterOutline);
      }
    }
  }, [novelMetadata, isOutlineApproved, currentChapterIndex, chapters, generateCurrentChapter, activeOperation]);


  const approveChapter = useCallback(() => {
    const currentChapterOutline = novelMetadata!.chapterOutlines[currentChapterIndex];

    setChapters((prevChapters) =>
      prevChapters.map((chapter) =>
        chapter.chapterNumber === currentChapterOutline.chapterNumber
          ? { ...chapter, status: ChapterStatus.APPROVED }
          : chapter
      )
    );
    setConsistencyReport(null); // Clear reports on approval

    // Move to next chapter
    if (currentChapterIndex < (novelMetadata?.chapterOutlines?.length || 0) - 1) {
      setCurrentChapterIndex((prev) => prev + 1);
    } else {
      alert('¡Todos los capítulos han sido aprobados!');
    }
  }, [chapters, currentChapterIndex, novelMetadata]);

  const rejectAndRegenerateChapter = useCallback(() => {
    const currentChapterOutline = novelMetadata!.chapterOutlines[currentChapterIndex];
    generateCurrentChapter(currentChapterOutline); // Regenerate with same feedback (if any)
    setConsistencyReport(null); // Clear reports on rejection/regeneration
  }, [currentChapterIndex, novelMetadata, generateCurrentChapter]);

  const modifyChapterWithFeedback = useCallback((feedbackText: string) => {
    const currentChapterOutline = novelMetadata!.chapterOutlines[currentChapterIndex];
    generateCurrentChapter(currentChapterOutline, feedbackText);
    setShowFeedbackModal(false);
    setFeedback(''); // Clear feedback after use
    setConsistencyReport(null); // Clear reports on modification
  }, [currentChapterIndex, novelMetadata, generateCurrentChapter]);

  const toggleChapterExpansion = useCallback((chapterNumber: number) => {
    setExpandedChapterNumbers(prev => {
      const newSet = new Set(prev);
      if (newSet.has(chapterNumber)) {
        newSet.delete(chapterNumber);
      } else {
        newSet.add(chapterNumber);
      }
      return newSet;
    });
  }, []);

  const handleGenerateAllChapters = useCallback(async () => {
    if (!novelMetadata || !isOutlineApproved || allChaptersApproved) {
      alert('No hay un esquema de novela aprobado o todos los capítulos ya están completos.');
      return;
    }

    setActiveOperation({ name: 'Generando todos los capítulos...', progress: 0 });
    setError(null);

    try {
      const totalChapters = novelMetadata.chapterOutlines.length;
      let completedChaptersCount = 0;

      for (let cIdx = 0; cIdx < totalChapters; cIdx++) {
        const chapterOutline = novelMetadata.chapterOutlines[cIdx];
        setCurrentChapterIndex(cIdx); // Update global index for UI consistency

        // Expand the current chapter for visibility
        setExpandedChapterNumbers(prev => new Set(prev).add(chapterOutline.chapterNumber));

        let currentChapterInState = chapters.find(c => c.chapterNumber === chapterOutline.chapterNumber);

        // Update progress message for current chapter
        const currentProgress = Math.min(99, Math.round((completedChaptersCount / totalChapters) * 100));
        setActiveOperation(prev => prev ? { ...prev, name: `Generando Capítulo ${chapterOutline.chapterNumber}... (${currentProgress}%)`, progress: currentProgress } : null);

        // Case 1: Chapter is already APPROVED, skip entirely.
        if (currentChapterInState?.status === ChapterStatus.APPROVED) {
          console.log(`Capítulo ${chapterOutline.chapterNumber} ya APROBADO, omitiendo.`);
          completedChaptersCount++;
          await new Promise(resolve => setTimeout(resolve, 100)); // Small delay for visual update
          continue; // Move to next chapter
        }
        // Case 2: Chapter is PENDING. Automatically APPROVE it.
        else if (currentChapterInState?.status === ChapterStatus.PENDING) {
          console.log(`Capítulo ${chapterOutline.chapterNumber} PENDIENTE, aprobando automáticamente.`);
          setChapters((prevChapters) =>
              prevChapters.map((chapter) =>
                  chapter.chapterNumber === chapterOutline.chapterNumber
                      ? { ...chapter, status: ChapterStatus.APPROVED }
                      : chapter
              )
          );
          completedChaptersCount++;
          await new Promise(resolve => setTimeout(resolve, 100)); // Small delay for visual update
          continue; // Move to next chapter
        }
        // Case 3: Chapter is REJECTED or not generated (or GENERATING due to a previous crash). Generate it.
        else {
          console.log(`Generando automáticamente Capítulo ${chapterOutline.chapterNumber}...`);
          await generateCurrentChapter(chapterOutline, '', true); // Pass true for isBulkOperation

          // After successful generation (which sets status to PENDING), immediately APPROVE it for this bulk operation.
          setChapters((prevChapters) =>
              prevChapters.map((chapter) =>
                  chapter.chapterNumber === chapterOutline.chapterNumber
                      ? { ...chapter, status: ChapterStatus.APPROVED }
                      : chapter
              )
          );
          completedChaptersCount++;
          await new Promise(resolve => setTimeout(resolve, 100)); // Delay after generation and approval
        }
      }
      alert('¡Todos los capítulos han sido generados y aprobados!');
    } catch (err) {
      console.error("Error during 'generate all chapters':", err);
      setError(`Se detuvo la generación de todos los capítulos debido a un error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setActiveOperation(null);
    }
  }, [novelMetadata, isOutlineApproved, chapters, generateCurrentChapter, allChaptersApproved]);

  const resetAppState = useCallback(() => {
    setNovelIdea('');
    setNovelMetadata(null);
    setChapters([]);
    setCurrentChapterIndex(0);
    setActiveOperation(null);
    setError(null);
    setFeedback('');
    setShowFeedbackModal(false);
    setReferenceDocuments([]);
    setConsistencyReport(null);
    setShowConsistencyReportModal(false);
    setExpandedChapterNumbers(() => new Set());
    setStyleSampleResult(null); // NEW: Reset style sample result
    setShowStyleSampleModal(false);
    setIsStyleApproved(false);
    setAuthorStylePreferences([
      { id: '1', authorName: 'Jorge Luis Borges' },
      { id: '2', authorName: 'Julio Cortázar' },
      { id: '3', authorName: 'Gabriel García Márquez' },
    ]); // Reintroduced: Reset author styles to default
    setNewAuthorName(''); // Reset new author input
    setStyleFeedback(''); // NEW: Reset style feedback

    setSelectedNarratorType(NarratorType.NONE); // NEW: Reset narrator type
    setSelectedNarrativeTechnique(NarrativeTechnique.NONE); // NEW: Reset narrative technique

    setIsOutlineApproved(false); // Reset outline approval
    setShowOutlineReviewModal(false); // Close outline review modal
    setOutlineFeedback(''); // Clear outline feedback
    setShowOutlineFeedbackModal(false); // Close outline feedback modal
    alert('Has iniciado una nueva novela. ¡Mucha suerte!');
  }, []);


  const exportNovel = useCallback(() => {
    if (!novelMetadata || chapters.length === 0) {
      alert('No hay novela para exportar.');
      return;
    }

    // Collect all approved chapters content
    let novelContent = `# ${novelMetadata.title}\n\n`;
    novelContent += `*Logline:* ${novelMetadata.logline}\n\n`;
    novelContent += `## Personajes Principales\n`;
    novelContent += novelMetadata.characters.map(c => `- **${c.name}:** ${c.description}`).join('\n') + '\n\n';
    novelContent += `## Ambientación\n${novelMetadata.setting}\n\n`;
    if (novelMetadata.subplots.length > 0) {
      novelContent += `## Subtramas\n`;
      novelContent += novelMetadata.subplots.map(sub => `- ${sub}`).join('\n') + '\n\n';
    }

    novelContent += `---\n\n`;

    chapters.forEach(chapter => {
      if (chapter.status === ChapterStatus.APPROVED) {
        novelContent += `# Capítulo ${chapter.chapterNumber}: ${chapter.title}\n\n`;
        novelContent += chapter.content + '\n\n';
        novelContent += '\n---\n\n'; // Separator between chapters
      }
    });

    const blob = new Blob([novelContent], { type: 'text/markdown;charset=utf-8' });
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = `${novelMetadata.title.replace(/\s/g, '_')}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(href);
  }, [novelMetadata, chapters]);

  // NEW: Save Draft functionality
  const saveCurrentDraft = useCallback(() => {
    if (!novelIdea.trim() && !novelMetadata) {
      alert('No hay contenido para guardar. Ingresa una idea de novela o genera un esquema primero.');
      return;
    }

    try {
      const draftId = crypto.randomUUID();
      const timestamp = Date.now();
      const novelTitle = novelMetadata?.title || novelIdea.substring(0, 30) + (novelIdea.length > 30 ? '...' : '') || 'Novela sin título';

      const savedData: SavedNovelState['savedData'] = {
        novelIdea,
        novelMetadata,
        chapters,
        currentChapterIndex,
        referenceDocuments,
        authorStylePreferences, // Reintroduced
        isStyleApproved,
        isOutlineApproved,
        expandedChapterNumbers: Array.from(expandedChapterNumbers), // Convert Set to Array for serialization
        selectedNarratorType, // NEW
        selectedNarrativeTechnique, // NEW
      };

      localStorage.setItem(`narrativeForge_draft_${draftId}`, JSON.stringify(savedData));

      const newMeta: SavedNovelMeta = { id: draftId, timestamp, novelTitle };
      const updatedMetas = [newMeta, ...savedDraftsMeta].sort((a, b) => b.timestamp - a.timestamp); // Add new, sort by newest
      localStorage.setItem('narrativeForge_drafts_meta', JSON.stringify(updatedMetas));
      setSavedDraftsMeta(updatedMetas);

      alert(`Borrador "${novelTitle}" guardado con éxito.`);
    } catch (e) {
      console.error("Error saving draft to localStorage:", e);
      setError("Error al guardar el borrador. Es posible que el almacenamiento local esté lleno.");
    }
  }, [novelIdea, novelMetadata, chapters, currentChapterIndex, referenceDocuments, authorStylePreferences, isStyleApproved, isOutlineApproved, expandedChapterNumbers, selectedNarratorType, selectedNarrativeTechnique, savedDraftsMeta]); // Reintroduced authorStylePreferences dependency

  // NEW: Load Draft functionality
  const loadSelectedDraft = useCallback((draftId: string) => {
    try {
      const savedDataString = localStorage.getItem(`narrativeForge_draft_${draftId}`);
      if (!savedDataString) {
        alert('No se encontró el borrador. Es posible que haya sido eliminado.');
        console.error(`Draft with ID ${draftId} not found.`);
        return;
      }

      const loadedState: SavedNovelState['savedData'] = JSON.parse(savedDataString);

      setNovelIdea(loadedState.novelIdea);
      setNovelMetadata(loadedState.novelMetadata);
      setChapters(loadedState.chapters);
      setCurrentChapterIndex(loadedState.currentChapterIndex);
      setReferenceDocuments(loadedState.referenceDocuments);
      setAuthorStylePreferences(loadedState.authorStylePreferences || [ // Reintroduced, with fallback for old drafts AND default authors
        { id: '1', authorName: 'Jorge Luis Borges' },
        { id: '2', authorName: 'Julio Cortázar' },
        { id: '3', authorName: 'Gabriel García Márquez' },
      ]);
      setIsStyleApproved(loadedState.isStyleApproved);
      setIsOutlineApproved(loadedState.isOutlineApproved);
      setExpandedChapterNumbers(new Set(loadedState.expandedChapterNumbers)); // Convert Array back to Set
      setSelectedNarratorType(loadedState.selectedNarratorType || NarratorType.NONE); // NEW
      setSelectedNarrativeTechnique(loadedState.selectedNarrativeTechnique || NarrativeTechnique.NONE); // NEW

      // Reset transient states and reports
      setError(null);
      setFeedback('');
      setShowFeedbackModal(false);
      setConsistencyReport(null);
      setShowConsistencyReportModal(false);
      setStyleSampleResult(null); // Style sample might be old, clear it.
      setShowStyleSampleModal(false);
      setNewAuthorName(''); // Clear new author input
      setStyleFeedback(''); // Clear style feedback
      setActiveOperation(null); // Ensure no active operations on load

      setShowLoadDraftModal(false); // Close the modal
      alert(`Borrador "${loadedState.novelMetadata?.title || loadedState.novelIdea.substring(0, 30)}" cargado con éxito.`);
    } catch (e) {
      console.error("Error loading draft from localStorage:", e);
      setError("Error al cargar el borrador. Los datos podrían estar corruptos.");
    }
  }, []);

  // NEW: Delete Draft functionality
  const deleteSavedDraft = useCallback((draftId: string) => {
    if (window.confirm('¿Estás seguro de que quieres eliminar este borrador? Esta acción es irreversible.')) {
      try {
        localStorage.removeItem(`narrativeForge_draft_${draftId}`);
        const updatedMetas = savedDraftsMeta.filter(meta => meta.id !== draftId);
        localStorage.setItem('narrativeForge_drafts_meta', JSON.stringify(updatedMetas));
        setSavedDraftsMeta(updatedMetas);
        alert('Borrador eliminado.');
      } catch (e) {
        console.error("Error deleting draft from localStorage:", e);
        setError("Error al eliminar el borrador.");
      }
    }
  }, [savedDraftsMeta]);

  // Derive the current chapter to display
  const currentChapterOutline = novelMetadata?.chapterOutlines[currentChapterIndex];
  const currentChapterInState = chapters.find(c => c.chapterNumber === currentChapterOutline?.chapterNumber);
  const currentChapterStatus = currentChapterInState?.status;

  // Updated anyLoadingState to use activeOperation
  const anyLoadingState = activeOperation !== null;

  return (
    <div className="min-h-screen bg-gray-50 text-gray-800 p-4 flex flex-col items-center">
      <h1 className="text-4xl font-extrabold text-indigo-800 mb-8 mt-4 tracking-tight">Narrative Forge</h1>

      {/* Global Progress Bar Overlay */}
      {activeOperation && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50">
          <ProgressBar progress={activeOperation.progress} message={activeOperation.name} />
        </div>
      )}

      {error && (
        <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mb-6 w-full max-w-2xl rounded" role="alert">
          <p className="font-bold">Error</p>
          <p>{error}</p>
        </div>
      )}

      {!novelMetadata ? (
        <div className="bg-white p-8 rounded-xl shadow-lg w-full max-w-2xl space-y-6">
          <h2 className="text-2xl font-semibold text-indigo-700 mb-4">Tu Idea de Novela</h2>
          <div className="relative">
            <textarea
              className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
              rows={6}
              value={novelIdea}
              onChange={handleIdeaChange}
              placeholder="Describí brevemente tu idea para la novela (ej: Un detective retirado debe resolver un misterio en una ciudad futurista sumergida), o pegá la URL de un vídeo de YouTube para usarlo como inspiración."
              aria-label="Idea de la novela"
              disabled={anyLoadingState}
            ></textarea>
          </div>

          <div className="space-y-4">
            <h3 className="text-lg font-medium text-gray-700">Documentos de Referencia (Opcional, máx. {MAX_REFERENCE_DOCS})</h3>
            <input
              type="file"
              multiple
              onChange={handleFileChange}
              className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 bg-white"
              accept=".pdf,.docx,.md,.txt"
              aria-label="Subir documentos de referencia"
              disabled={anyLoadingState}
            />
            <div className="flex flex-wrap gap-2 mt-2">
              {referenceDocuments.map((doc) => (
                <span key={doc.id} className="inline-flex items-center px-3 py-1 bg-indigo-100 text-indigo-800 text-xs font-medium rounded-full">
                  {doc.name}
                  <button
                    onClick={() => removeReferenceDocument(doc.id)}
                    className="ml-2 -mr-0.5 h-4 w-4 inline-flex items-center justify-center rounded-full bg-indigo-200 text-indigo-700 hover:bg-indigo-300"
                    aria-label={`Remover ${doc.name}`}
                    disabled={anyLoadingState}
                  >
                    &times;
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* NEW: Narrator Type and Narrative Technique Selects */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-6">
            <div>
              <label htmlFor="narratorType" className="block text-lg font-medium text-gray-700 mb-2">Tipo de Narrador</label>
              <select
                id="narratorType"
                value={selectedNarratorType}
                onChange={handleNarratorTypeChange}
                className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
                disabled={anyLoadingState}
              >
                {Object.values(NarratorType).map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="narrativeTechnique" className="block text-lg font-medium text-gray-700 mb-2">Técnica Narrativa</label>
              <select
                id="narrativeTechnique"
                value={selectedNarrativeTechnique}
                onChange={handleNarrativeTechniqueChange}
                className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
                disabled={anyLoadingState}
              >
                {Object.values(NarrativeTechnique).map(technique => (
                  <option key={technique} value={technique}>{technique}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Reintroduced: Autores para Influencia de Estilo */}
          <div className="space-y-4 mt-6">
            <h3 className="text-lg font-medium text-gray-700">Autores para Influencia de Estilo (Opcional)</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={newAuthorName}
                onChange={(e) => setNewAuthorName(e.target.value)}
                placeholder="Nombre del autor (ej: Gabriel García Márquez)"
                className="flex-grow p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
                aria-label="Nombre del autor a imitar"
                disabled={anyLoadingState}
              />
              <button
                onClick={handleAddAuthorStyle}
                disabled={anyLoadingState || !newAuthorName.trim()}
                className={`px-4 py-2 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  anyLoadingState || !newAuthorName.trim() ? 'bg-indigo-300 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                Agregar
              </button>
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              {authorStylePreferences.map((author) => (
                <span key={author.id} className="inline-flex items-center px-3 py-1 bg-purple-100 text-purple-800 text-xs font-medium rounded-full">
                  {author.authorName}
                  <button
                    onClick={() => handleRemoveAuthorStyle(author.id)}
                    className="ml-2 -mr-0.5 h-4 w-4 inline-flex items-center justify-center rounded-full bg-purple-200 text-purple-700 hover:bg-purple-300"
                    aria-label={`Remover ${author.authorName}`}
                    disabled={anyLoadingState}
                  >
                    &times;
                  </button>
                </span>
              ))}
            </div>
          </div>


          {/* Load Draft Button - always visible on initial screen */}
          {savedDraftsMeta.length > 0 && (
            <div className="flex justify-center mt-6">
              <button
                onClick={() => setShowLoadDraftModal(true)}
                disabled={anyLoadingState}
                className="px-6 py-3 rounded-lg text-white font-semibold transition-colors duration-200 bg-teal-600 hover:bg-teal-700"
              >
                Cargar Borrador
              </button>
            </div>
          )}

          {novelIdea.trim() && !activeOperation?.name?.includes('URL de YouTube') && (
            <div className="flex flex-col sm:flex-row gap-4 justify-center mt-6">
              <button
                onClick={() => handleGenerateStyleSample()}
                disabled={anyLoadingState || !novelIdea.trim()}
                className={`px-6 py-3 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  anyLoadingState || !novelIdea.trim() ? 'bg-indigo-300 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
                aria-disabled={anyLoadingState || !novelIdea.trim()}
              >
                {activeOperation?.name === 'Evaluando estilo...' ? `${activeOperation.name.replace('...', '')} (${activeOperation.progress}%)` : 'Evaluar Estilo'}
              </button>
              <button
                onClick={() => startNovelGeneration(novelIdea)}
                disabled={anyLoadingState || !novelIdea.trim() || !isStyleApproved}
                className={`px-6 py-3 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  anyLoadingState || !novelIdea.trim() || !isStyleApproved ? 'bg-green-300 cursor-not-allowed' : 'bg-green-600 hover:bg-green-700'
                }`}
                aria-disabled={anyLoadingState || !novelIdea.trim() || !isStyleApproved}
              >
                {activeOperation?.name === 'Generando esbozo de novela...' ? `${activeOperation.name.replace('...', '')} (${activeOperation.progress}%)` : 'Generar Esbozo de Novela'}
              </button>
            </div>
          )}
        </div>
      ) : ( // novelMetadata exists
        isOutlineApproved ? ( // AND outline is approved -> Show chapter view
          <div className="w-full max-w-6xl flex flex-col md:flex-row bg-white rounded-xl shadow-lg overflow-hidden h-[calc(100vh-100px)]">
            {/* Left Column: Novel Metadata & Outline */}
            <div className="md:w-1/2 w-full p-6 border-b md:border-b-0 md:border-r border-indigo-100 overflow-y-auto flex-shrink-0">
              <h2 className="text-2xl font-semibold text-indigo-700 mb-4">Detalles de la Novela</h2>
              <h3 className="text-xl font-bold text-gray-900 mb-2">{novelMetadata.title}</h3>
              <p className="text-gray-600 italic mb-4">{novelMetadata.logline}</p>

              <div className="mb-6">
                <h4 className="text-lg font-semibold text-gray-800 mb-2">Personajes Principales</h4>
                <ul className="list-disc list-inside text-gray-700 space-y-1">
                  {novelMetadata.characters.map((char, index) => (
                    <li key={index}>
                      <span className="font-medium">{char.name}:</span> {char.description}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mb-6">
                <h4 className="text-lg font-semibold text-gray-800 mb-2">Ambientación</h4>
                <p className="text-gray-700">{novelMetadata.setting}</p>
              </div>

              {novelMetadata.subplots.length > 0 && (
                <div className="mb-6">
                  <h4 className="text-lg font-semibold text-gray-800 mb-2">Subtramas</h4>
                  <ul className="list-disc list-inside text-gray-700 space-y-1">
                    {novelMetadata.subplots.map((sub, index) => (
                      <li key={index}>{sub}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h4 className="text-lg font-semibold text-indigo-700 mb-3">Esquema de Capítulos</h4>
                <ul className="space-y-3">
                  {novelMetadata.chapterOutlines.map((chapterOutline) => (
                    <li key={chapterOutline.chapterNumber} className="border-b border-indigo-50 pb-3">
                      <button
                        onClick={() => toggleChapterExpansion(chapterOutline.chapterNumber)}
                        className="w-full text-left font-medium text-gray-800 hover:text-indigo-600 transition-colors duration-150 focus:outline-none"
                        aria-expanded={expandedChapterNumbers.has(chapterOutline.chapterNumber)}
                        aria-controls={`chapter-outline-${chapterOutline.chapterNumber}`}
                      >
                        Capítulo {chapterOutline.chapterNumber}: {chapterOutline.title}
                        <span className="float-right transform transition-transform duration-200">
                          {expandedChapterNumbers.has(chapterOutline.chapterNumber) ? '▲' : '▼'}
                        </span>
                      </button>
                      {expandedChapterNumbers.has(chapterOutline.chapterNumber) && (
                        <div id={`chapter-outline-${chapterOutline.chapterNumber}`} className="mt-2 text-sm text-gray-600 pl-4">
                          <p className="mb-1"><strong>Resumen del Capítulo:</strong> {chapterOutline.summary}</p>
                          <p className="text-gray-600 pl-4"><strong>Eventos clave:</strong> {chapterOutline.keyEvents.join(', ')}</p>
                          <p className="text-gray-600 pl-4"><strong>Palabras objetivo:</strong> {chapterOutline.wordCountTarget}</p>
                          <p className="text-gray-600 pl-4"><strong>Cliffhanger:</strong> {chapterOutline.cliffhanger}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Right Column: Generated Chapters & Controls */}
            <div className="md:w-1/2 w-full p-6 relative flex flex-col">
              <h2 className="text-2xl font-semibold text-indigo-700 mb-4">Capítulos Generados</h2>
              <div className="flex-grow overflow-y-auto pr-2" style={{ paddingBottom: '100px' }}> {/* Added padding-bottom to account for sticky buttons */}
                {chapters.length === 0 && !anyLoadingState && (
                  <p className="text-gray-500 italic">No hay capítulos generados. El primer capítulo se generará automáticamente.</p>
                )}
                {chapters.map((chapter) => (
                  <div key={chapter.chapterNumber} className="mb-6 p-4 border border-gray-200 rounded-lg shadow-sm bg-white">
                    <button
                      onClick={() => toggleChapterExpansion(chapter.chapterNumber)}
                      className="w-full text-left flex justify-between items-center text-lg font-semibold text-gray-800 hover:text-indigo-600 transition-colors duration-150 focus:outline-none"
                      aria-expanded={expandedChapterNumbers.has(chapter.chapterNumber)}
                      aria-controls={`chapter-content-${chapter.chapterNumber}`}
                    >
                      Capítulo {chapter.chapterNumber}: {chapter.title}
                      <span
                        className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                          chapter.status === ChapterStatus.APPROVED ? 'bg-green-100 text-green-800' :
                          chapter.status === ChapterStatus.PENDING ? 'bg-yellow-100 text-yellow-800' :
                          chapter.status === ChapterStatus.GENERATING ? 'bg-blue-100 text-blue-800 animate-pulse' :
                          'bg-red-100 text-red-800'
                        }`}
                      >
                        {chapter.status === ChapterStatus.GENERATING ? 'Generando...' : chapter.status === ChapterStatus.PENDING ? 'Pendiente' : chapter.status === ChapterStatus.APPROVED ? 'Aprobado' : 'Rechazado'}
                      </span>
                    </button>
                    {expandedChapterNumbers.has(chapter.chapterNumber) && (
                      <div id={`chapter-content-${chapter.chapterNumber}`} className="mt-3 text-gray-700 leading-relaxed text-sm">
                        {chapter.status === ChapterStatus.GENERATING ? (
                          <p className="flex justify-center py-4 text-gray-500 italic">Generando contenido...</p>
                        ) : (
                          <MarkdownViewer content={chapter.content} />
                        )}
                        {chapter.wordCount !== undefined && chapter.wordCount !== null && (
                          <p className="text-xs text-gray-500 mt-2">Palabras: {chapter.wordCount}</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
                {error && (
                  <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mt-4 rounded" role="alert">
                    <p className="font-bold">Error en Generación de Capítulo</p>
                    <p>{error}</p>
                  </div>
                )}
              </div>

              {/* Sticky Action Buttons */}
              <div className="absolute bottom-0 left-0 right-0 p-4 bg-white border-t border-gray-100 shadow-md flex flex-wrap justify-center gap-3">
                {currentChapterInState && (currentChapterStatus === ChapterStatus.PENDING || currentChapterStatus === ChapterStatus.REJECTED) && (
                  <>
                    <button
                      onClick={approveChapter}
                      disabled={anyLoadingState}
                      className="px-5 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-opacity-50"
                    >
                      Aprobar Capítulo
                    </button>
                    <button
                      onClick={rejectAndRegenerateChapter}
                      disabled={anyLoadingState}
                      className="px-5 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-opacity-50"
                    >
                      Rechazar y Regenerar
                    </button>
                    <button
                      onClick={() => setShowFeedbackModal(true)}
                      disabled={anyLoadingState}
                      className="px-5 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:ring-opacity-50"
                    >
                      Modificar con Feedback
                    </button>
                  </>
                )}
                {/* NEW: Generate All Chapters Button */}
                {novelMetadata && isOutlineApproved && !allChaptersApproved && (
                  <button
                    onClick={handleGenerateAllChapters}
                    disabled={anyLoadingState}
                    className="px-5 py-2 bg-orange-700 text-white rounded-lg hover:bg-orange-800 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-orange-600 focus:ring-opacity-50"
                  >
                    {activeOperation?.name?.startsWith('Generando todos los capítulos...') || activeOperation?.name?.startsWith('Generando Capítulo') ? 'Generando Todo...' : 'Generar Todos los Capítulos'}
                  </button>
                )}
                {/* Save Draft Button */}
                {(novelIdea.trim() || novelMetadata) && ( // Only show if there's something to save
                  <button
                    onClick={saveCurrentDraft}
                    disabled={anyLoadingState}
                    className="px-5 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-orange-500 focus:ring-opacity-50"
                  >
                    Guardar Borrador
                  </button>
                )}
                {allChaptersApproved && (
                  <button
                    onClick={exportNovel}
                    disabled={anyLoadingState}
                    className="px-5 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-opacity-50"
                  >
                    Exportar Novela
                  </button>
                )}
                {/* Load Draft Button */}
                {savedDraftsMeta.length > 0 && (
                  <button
                    onClick={() => setShowLoadDraftModal(true)}
                    disabled={anyLoadingState}
                    className="px-5 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:ring-opacity-50"
                  >
                    Cargar Borrador
                  </button>
                )}
                {novelMetadata && (
                  <button
                    onClick={resetAppState}
                    disabled={anyLoadingState}
                    className="px-5 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-gray-500 focus:ring-opacity-50"
                  >
                    Nueva Novela
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : ( // novelMetadata exists but outline is NOT approved -> Show outline review modal/section
          <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50 p-4">
            <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-3xl h-[90vh] flex flex-col">
              <h3 className="text-xl font-semibold text-indigo-700 mb-4">Revisar Esbozo de Novela</h3>
              {novelMetadata && (
                <div className="flex-grow overflow-y-auto border border-gray-200 p-4 rounded-lg bg-gray-50 mb-4">
                  <h4 className="text-lg font-bold text-gray-900 mb-2">{novelMetadata.title}</h4>
                  <p className="text-gray-600 italic mb-4">{novelMetadata.logline}</p>

                  <div className="mb-4">
                    <h5 className="font-semibold text-gray-800 mb-1">Personajes Principales</h5>
                    <ul className="list-disc list-inside text-gray-700 text-sm">
                      {novelMetadata.characters.map((char, index) => (
                        <li key={index}><span className="font-medium">{char.name}:</span> {char.description}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="mb-4">
                    <h5 className="font-semibold text-gray-800 mb-1">Ambientación</h5>
                    <p className="text-gray-700 text-sm">{novelMetadata.setting}</p>
                  </div>

                  {novelMetadata.subplots.length > 0 && (
                    <div className="mb-4">
                      <h5 className="font-semibold text-gray-800 mb-1">Subtramas</h5>
                      <ul className="list-disc list-inside text-gray-700 text-sm">
                        {novelMetadata.subplots.map((sub, index) => (
                          <li key={index}>{sub}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="mb-4">
                    <h5 className="font-semibold text-indigo-700 mb-2">Resumen General de Estructura</h5>
                    <p className="text-gray-700 text-sm">
                      **Capítulos propuestos:** {novelMetadata.totalChaptersCount ?? 'N/A'}<br/>
                      **Palabras por capítulo:** {novelMetadata.wordsPerChapterTarget ?? 'N/A'}
                    </p>
                  </div>

                  <div>
                    <h5 className="font-semibold text-indigo-700 mb-2">Esquema Detallado de Capítulos</h5>
                    <ul className="space-y-3">
                      {novelMetadata.chapterOutlines.map((chapterOutline) => (
                        <li key={chapterOutline.chapterNumber} className="border-b border-indigo-50 pb-2 text-sm">
                          <p className="font-medium text-gray-800">Capítulo {chapterOutline.chapterNumber}: {chapterOutline.title}</p>
                          <p className="text-gray-600"><strong>Resumen del Capítulo:</strong> {chapterOutline.summary}</p>
                          <p className="text-gray-600 pl-4"><strong>Eventos clave:</strong> {chapterOutline.keyEvents.join(', ')}</p>
                          <p className="text-gray-600 pl-4"><strong>Palabras objetivo:</strong> {chapterOutline.wordCountTarget ?? 'N/A'}</p>
                          <p className="text-gray-600 pl-4"><strong>Cliffhanger:</strong> {chapterOutline.cliffhanger}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              <div className="flex justify-end gap-3 mt-4">
                <button
                  onClick={handleRequestOutlineChanges}
                  disabled={anyLoadingState}
                  className="px-6 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-yellow-500 focus:ring-opacity-50"
                >
                  Solicitar Cambios
                </button>
                <button
                  onClick={handleApproveOutline}
                  disabled={anyLoadingState}
                  className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-green-500 focus:ring-opacity-50"
                >
                  Aprobar Esbozo
                </button>
              </div>
            </div>
          </div>
        )
      )}

      {/* Feedback Modal */}
      {showFeedbackModal && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-md">
            <h3 className="text-xl font-semibold text-indigo-700 mb-4">Feedback para el Capítulo</h3>
            <textarea
              className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
              rows={5}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Escribí tus sugerencias para mejorar el capítulo (ej: El personaje principal necesita mostrar más dudas aquí, la descripción del paisaje es demasiado breve, el cliffhanger no es lo suficientemente impactante)."
              aria-label="Feedback para el capítulo"
              disabled={anyLoadingState}
            ></textarea>
            <div className="flex justify-end gap-3 mt-4">
              <button
                onClick={() => setShowFeedbackModal(false)}
                className="px-4 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 transition-colors duration-200"
              >
                Cancelar
              </button>
              <button
                onClick={() => modifyChapterWithFeedback(feedback)}
                disabled={anyLoadingState || !feedback.trim()}
                className={`px-4 py-2 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  anyLoadingState || !feedback.trim() ? 'bg-indigo-300 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                Enviar Feedback y Regenerar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Outline Feedback Modal */}
      {showOutlineFeedbackModal && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-md">
            <h3 className="text-xl font-semibold text-indigo-700 mb-4">Solicitar Cambios en el Esbozo</h3>
            <textarea
              className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white"
              rows={5}
              value={outlineFeedback}
              onChange={(e) => setOutlineFeedback(e.target.value)}
              placeholder="Describe los cambios que te gustaría ver en el esquema (ej: Quiero que la subtrama de romance sea más prominente, el personaje X necesita un arco de redención más claro, necesito más de 35 capítulos)."
              aria-label="Feedback para el esquema de la novela"
              disabled={anyLoadingState}
            ></textarea>
            <div className="flex justify-end gap-3 mt-4">
              <button
                onClick={() => setShowOutlineFeedbackModal(false)}
                className="px-4 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 transition-colors duration-200"
              >
                Cancelar
              </button>
              <button
                onClick={handleModifyOutlineWithFeedback}
                disabled={anyLoadingState || !outlineFeedback.trim()}
                className={`px-4 py-2 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  anyLoadingState || !outlineFeedback.trim() ? 'bg-indigo-300 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                Enviar Feedback y Regenerar Esbozo
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Consistency Report Modal */}
      {showConsistencyReportModal && consistencyReport && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50 p-4">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-3xl h-[90vh] flex flex-col">
            <h3 className="text-xl font-semibold text-indigo-700 mb-4">Reporte de Consistencia</h3>
            <div className="flex-grow overflow-y-auto border border-gray-200 p-4 rounded-lg bg-gray-50 mb-4">
              <MarkdownViewer content={consistencyReport} />
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setShowConsistencyReportModal(false)}
                className="px-6 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors duration-200"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Style Sample Modal */}
      {showStyleSampleModal && styleSampleResult && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50 p-4">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-3xl flex flex-col">
            <h3 className="text-xl font-semibold text-indigo-700 mb-4">Muestra de Estilo Generada</h3>
            
            <div className="bg-indigo-50 p-4 rounded-lg shadow-inner text-gray-700 mb-4">
              <p className="font-semibold mb-2">Evaluación de Estilo:</p>
              <p>{styleSampleResult.styleExplanation}</p>
            </div>

            <div className="flex-grow overflow-y-auto border border-gray-200 p-4 rounded-lg bg-gray-50 mb-4">
              <MarkdownViewer content={styleSampleResult.sample} />
            </div>
            <p className="text-sm text-gray-600 mb-4">¿Este estilo se alinea con tus expectativas? Si no, podés proporcionar feedback y regenerar.</p>

            <textarea
              className="w-full p-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent text-gray-700 shadow-sm bg-white mb-4"
              rows={3}
              value={styleFeedback}
              onChange={(e) => setStyleFeedback(e.target.value)}
              placeholder="Escribe tu feedback para refinar el estilo (ej: 'Necesita un tono más melancólico', 'Menos formal, por favor', 'Intenta con más descripciones vívidas')."
              aria-label="Feedback para la muestra de estilo"
              disabled={activeOperation !== null}
            ></textarea>

            <div className="flex justify-end gap-3">
              <button
                onClick={handleCloseStyleModal}
                disabled={activeOperation !== null}
                className="px-6 py-2 bg-gray-300 text-gray-800 rounded-lg hover:bg-gray-400 transition-colors duration-200"
              >
                Cerrar
              </button>
              <button
                onClick={handleRegenerateStyleWithFeedback}
                disabled={activeOperation !== null || !styleFeedback.trim()}
                className={`px-6 py-2 rounded-lg text-white font-semibold transition-colors duration-200 ${
                  activeOperation !== null || !styleFeedback.trim() ? 'bg-yellow-300 cursor-not-allowed' : 'bg-yellow-600 hover:bg-yellow-700'
                }`}
              >
                {activeOperation?.name === 'Evaluando estilo...' ? `${activeOperation.name.replace('...', '')} (${activeOperation.progress}%)` : 'Enviar Feedback y Regenerar'}
              </button>
              <button
                onClick={handleApproveStyle}
                disabled={activeOperation !== null}
                className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors duration-200"
              >
                Aprobar Estilo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NEW: Load Drafts Modal */}
      {showLoadDraftModal && (
        <div className="fixed inset-0 bg-gray-200 bg-opacity-75 flex items-center justify-center z-50 p-4">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-2xl h-[80vh] flex flex-col">
            <h3 className="2xl font-semibold text-teal-700 mb-4">Cargar Borrador de Novela</h3>
            {savedDraftsMeta.length === 0 ? (
              <p className="text-gray-500 italic flex-grow flex items-center justify-center">No hay borradores guardados.</p>
            ) : (
              <div className="flex-grow overflow-y-auto border border-gray-200 p-4 rounded-lg bg-gray-50 mb-4">
                <ul className="space-y-3">
                  {savedDraftsMeta.map((draft) => (
                    <li key={draft.id} className="flex items-center justify-between p-3 bg-white rounded-lg shadow-sm border border-gray-100">
                      <div>
                        <p className="font-semibold text-gray-800">{draft.novelTitle}</p>
                        <p className="text-sm text-gray-500">
                          Guardado el: {new Date(draft.timestamp).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => loadSelectedDraft(draft.id)}
                          className="px-4 py-2 bg-teal-500 text-white rounded-lg hover:bg-teal-600 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-teal-400 focus:ring-opacity-50"
                        >
                          Cargar
                        </button>
                        <button
                          onClick={() => deleteSavedDraft(draft.id)}
                          className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-red-400 focus:ring-opacity-50"
                        >
                          Eliminar
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end mt-4">
              <button
                onClick={() => setShowLoadDraftModal(false)}
                className="px-6 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors duration-200"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;