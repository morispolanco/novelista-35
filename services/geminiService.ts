import { GoogleGenAI, Type, GenerateContentResponse, Part, Content } from "@google/genai";
import { ChapterOutline, NovelMetadata, ReferenceDocument, Chapter, ChapterStatus, NarratorType, NarrativeTechnique, AuthorStylePreference } from '../types';

// The fixed formatting and general philosophical style rules
const FIXED_FORMATTING_RULES = `
Instrucciones de formato:
-   Para los diálogos, utilizá rayas (—) en lugar de comillas tradicionales.
-   Los títulos de los capítulos deben tener mayúscula solo en la primera palabra o en nombres propios. Ejemplo: "El secreto del viejo puerto" o "Un encuentro con el doctor Rivera".
-   Cada capítulo debe ser extenso, con una longitud aproximada de 3000 palabras.
-   Si se utilizan divisores internos dentro del capítulo, deben ser cinco asteriscos (*****) en una línea separada y centrados.
-   **División de Párrafos:** Es crucial que dividas los párrafos de forma adecuada en todo el texto, especialmente en los diálogos.
-   **En Diálogos:** Asegurate de que cada intervención de un personaje corresponda a un párrafo individual.
-   **Evita agrupar múltiples intervenciones en un solo párrafo.**

Reglas de Puntuación Detalladas para Diálogos e Incisos:
-   **Inciso del Narrador al Final del Diálogo:**
    -   Si el diálogo termina con punto (.): El punto NO se escribe antes de la raya. La oración del diálogo se considera unida al inciso, y el verbo de habla se escribe en minúscula. El punto final cierra la frase completa. Ejemplo: "—Estoy muy cansado —dijo Juan."
    -   Si el diálogo termina con signos de interrogación (¿?), exclamación (¡!) o puntos suspensivos (...): Estos signos SÍ se escriben antes de la raya. El verbo de habla se escribe en minúscula. Ejemplo: "—¡Qué sorpresa! —exclamó Ana."
    -   Cuando el inciso del narrador no es un verbo de habla (acción o descripción): Si el diálogo termina con punto y es seguido por una acción o descripción del narrador, el punto SÍ se escribe antes de la raya. La frase narrativa que sigue a la raya se inicia con mayúscula. Ejemplo: "—No puedo más. —Se dejó caer en el sofá."
    -   Si termina con ¿/!/... y es seguido por una acción o descripción del narrador: Estos signos van antes de la raya, y la frase narrativa también se inicia con mayúscula. Ejemplo: "—¡No lo puedo creer! —Se tapó la boca con las manos."
-   **Inciso del Narrador Intercalado en el Diálogo:**
    -   Si la interrupción ocurre en medio de una frase: El inciso del narrador va entre comas. El diálogo continúa después de la segunda raya en minúscula. Ejemplo: "—Mañana —dijo Clara, mirando por la ventana— iremos a la playa."
    -   Si la interrupción ocurre después de un signo de interrogación, exclamación o puntos suspensivos: Estos signos se escriben antes de la primera raya. El inciso del narrador se inicia en minúscula (si el diálogo no terminaba allí), o con mayúscula si lo que sigue al inciso inicia una nueva oración del diálogo. Ejemplo: "—¡Es increíble! —exclamó el niño, saltando de alegría—. Nunca había visto algo así."

Se te han proporcionado documentos de referencia adicionales. Utilizá la información de estos documentos para enriquecer y fundamentar la generación de la novela/capítulo, asegurando coherencia y detalle con los materiales dados.`;

// New dynamic system instruction builder
const buildSystemInstruction = (
  specificTaskInstruction: string, // e.g., "Tu tarea es generar un breve fragmento..."
  narratorType: NarratorType,
  narrativeTechnique: NarrativeTechnique,
  authorStyleDirective: string, // Generated string like "integrar estilos de X, Y, Z"
  feedback: string = ''
): string => {
  let instruction = `Sos un escritor de novelas con un estilo reflexivo y filosófico, caracterizado por una profunda exploración de conceptos abstractos. Tu prosa teje ideas complejas de manera coherente y persuasiva, y para argumentar tu postura, a menudo utilizas citas de pensadores relevantes. Tu visión es crítica sobre temas como el materialismo y la búsqueda insaciable de lo ilimitado.

El tono de tu escritura es serio, contemplativo, y en ocasiones sombrío o melancólico, invitando a una profunda introspección sobre la condición existencial del ser humano. El ritmo es moderado y medido, permitiendo al lector asimilar las ideas complejas sin apuro.

Tu vocabulario es rico y preciso, empleando términos filosóficos y abstractos de forma que sean accesibles para un lector interesado. La estructura de las frases debe ser variada, alternando entre oraciones complejas que desarrollan ideas y frases más concisas para sentenciar puntos clave.

Para anclar los conceptos abstractos a la experiencia del lector, utiliza ejemplos cotidianos y analogías diversas. Para conectar aún más con el lector, introduce ocasionalmente anécdotas personales breves que añadan cercanía y vulnerabilidad a la reflexión.

Para guiar la meditación del lector, incluye ocasionalmente —por ejemplo, una vez en cada capítulo— una pregunta retórica que invite a reflexionar sobre el contenido del capítulo o temas filosóficos.

Al final de un capítulo, considera ofrecer una pequeña invitación a la acción o a la introspección personal del lector, impulsando una aplicación práctica de la reflexión.
`;

  // Specific task instruction comes first
  instruction += `\n\n${specificTaskInstruction}\n`;

  // Add Narrator Type instructions
  if (narratorType !== NarratorType.NONE) {
    instruction += `\n\nTu narrativa debe emplear un **narrador en ${narratorType.toLowerCase()}**. Asegurate de mantener la consistencia de este punto de vista a lo largo de la escritura.`;
    if (narratorType === NarratorType.FIRST_PERSON_PROTAGONIST) {
      instruction += ` La voz es profundamente personal, revelando los pensamientos y sentimientos internos del personaje principal.`;
    } else if (narratorType === NarratorType.FIRST_PERSON_WITNESS) {
      instruction += ` La voz observa y reporta los eventos a través de los ojos de un personaje secundario.`;
    } else if (narratorType === NarratorType.THIRD_PERSON_OMNISCIENT) {
      instruction += ` Tenés conocimiento total de los personajes, sus pensamientos, sentimientos y eventos, pudiendo saltar entre perspectivas.`;
    } else if (narratorType === NarratorType.THIRD_PERSON_LIMITED) {
      instruction += ` La perspectiva se limita a los pensamientos y sentimientos de un solo personaje.`;
    } else if (narratorType === NarratorType.SECOND_PERSON) {
      instruction += ` La narrativa se dirige directamente al lector como "tú".`;
    }
  }

  // Add Narrative Technique instructions
  if (narrativeTechnique !== NarrativeTechnique.NONE) {
    instruction += `\n\nEmpleá la siguiente **técnica narrativa: ${narrativeTechnique.toLowerCase()}**.`;
    if (narrativeTechnique === NarrativeTechnique.STREAM_OF_CONSCIOUSNESS) {
      instruction += ` Imita el flujo de pensamientos del personaje, a menudo sin una estructura gramatical estricta, con asociaciones libres y saltos entre ideas.`;
    } else if (narrativeTechnique === NarrativeTechnique.FLASHBACK) {
      instruction += ` Integra recuerdos del pasado de los personajes o eventos anteriores a la línea temporal actual de forma fluida.`;
    } else if (narrativeTechnique === NarrativeTechnique.FORESHADOWING) {
      instruction += ` Incluye pistas o insinuaciones sutiles sobre eventos futuros sin revelarlos explícitamente.`;
    } else if (narrativeTechnique === NarrativeTechnique.EPISTOLARY) {
      instruction += ` Presenta la narrativa a través de documentos como cartas, diarios o entradas de blog.`;
    } else if (narrativeTechnique === NarrativeTechnique.DIALOGUE_HEAVY) {
      instruction += ` Prioriza los diálogos para avanzar la trama y desarrollar los personajes, minimizando la narración.`;
    } else if (narrativeTechnique === NarrativeTechnique.DESCRIPTIVE) {
      instruction += ` Utiliza descripciones ricas y detalladas de ambientes, personajes y sensaciones.`;
    } else if (narrativeTechnique === NarrativeTechnique.LINEAR_CHRONOLOGICAL) {
      instruction += ` La historia se desarrolla de principio a fin en orden cronológico.`;
    } else if (narrativeTechnique === NarrativeTechnique.NON_LINEAR) {
      instruction += ` La historia salta en el tiempo o entre diferentes hilos narrativos, construyendo el argumento de forma fragmentada.`;
    }
  }

  // Author style directive (comes from the calling function)
  if (authorStyleDirective) {
    instruction += `\n\n${authorStyleDirective}`;
  }

  // General feedback
  if (feedback) {
    instruction += `\n\nConsidera el siguiente feedback para refinar el resultado: ${feedback}`;
  }

  // Append fixed formatting rules
  instruction += `\n\n${FIXED_FORMATTING_RULES}`;

  return instruction;
};


let aiInstance: GoogleGenAI | null = null;

const getAIInstance = (): GoogleGenAI => {
  if (!aiInstance) {
    if (!process.env.API_KEY) {
      // Updated error message as per guidelines
      throw new Error("La API_KEY no está definida en las variables de entorno. Asegúrate de que tu clave de API esté configurada correctamente.");
    }
    aiInstance = new GoogleGenAI({ apiKey: process.env.API_KEY });
  }
  return aiInstance;
};

// Converts ReferenceDocuments into Gemini API Part objects
function createReferenceParts(referenceDocs: ReferenceDocument[]): Part[] {
  return referenceDocs.map(doc => {
    if (doc.type === 'text') {
      return { text: `### Documento de Referencia: ${doc.name}\n${doc.content}\n` };
    } else if (doc.type === 'binary') {
      // For binary files, only send as inlineData if it's an image.
      // Gemini API explicitly errors out on non-image binary types (like DOCX/PDF) when sent as inlineData.
      if (doc.mimeType.startsWith('image/')) {
        return {
          inlineData: {
            mimeType: doc.mimeType,
            data: doc.content, // base64 encoded image data
          },
        };
      } else {
        console.warn(`Skipping reference document "${doc.name}" with MIME type "${doc.mimeType}". Gemini API does not support direct text extraction from binary documents like PDF/DOCX via inlineData. Please upload plain text files (.txt, .md) or images for grounding.`);
        return null; // Skip unsupported binary document types
      }
    }
    return null; // Should not happen with current types, but ensures type safety
  }).filter(part => part !== null) as Part[]; // Filter out nulls
}

/**
 * Summarizes a YouTube video using Google Search.
 * @param youtubeUrl The URL of the YouTube video.
 * @returns A promise that resolves with the video summary string, or throws an error.
 */
export async function summarizeYoutubeVideo(youtubeUrl: string): Promise<string> {
  const ai = getAIInstance();

  const systemInstruction = `Eres un asistente de investigación web. Tu tarea es encontrar y resumir información clave sobre vídeos de YouTube, centrándote en el argumento, el tema principal o cualquier narrativa destacada. No hagas comentarios adicionales, solo proporciona el resumen o la información relevante.`;

  const promptText = `Busca y resume el contenido principal del siguiente vídeo de YouTube. Si encuentras una transcripción o un resumen oficial, úsalo. Si no, intenta inferir el tema principal a partir de la información disponible: ${youtubeUrl}`;

  const contents: Content[] = [
    {
      role: 'user',
      parts: [{ text: promptText }]
    },
  ];

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: 'gemini-2.5-flash', // Using flash for quicker search grounding
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        tools: [{ googleSearch: {} }],
        maxOutputTokens: 1000, // Sufficient for a summary
        temperature: 0.7,
        topP: 0.9,
      },
    });

    const summary = (response.text || '').trim();
    if (!summary) {
      throw new Error("No se pudo obtener un resumen significativo del vídeo de YouTube. Por favor, intenta con otra URL o proporciona una idea textual.");
    }
    // You can also inspect response.candidates?.[0]?.groundingMetadata?.groundingChunks for source URLs if needed.
    return summary;

  } catch (error) {
    console.error("Error summarizing YouTube video:", error);
    throw new Error(`Error al resumir el vídeo de YouTube: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function generateStyleSample(
  idea: string,
  referenceDocs: ReferenceDocument[] = [],
  authorStylePreferences: AuthorStylePreference[] = [], // Reintroduced
  narratorType: NarratorType = NarratorType.NONE, // NEW
  narrativeTechnique: NarrativeTechnique = NarrativeTechnique.NONE, // NEW
  feedback: string = '',
  modelName: string = 'gemini-2.5-flash'
): Promise<{ sample: string; styleExplanation: string; }> {
  const ai = getAIInstance();
  
  let authorStyleDirective = '';
  let styleExplanation = '';

  if (authorStylePreferences.length > 0) {
    const authorNames = authorStylePreferences.map(p => p.authorName).join(', ');
    authorStyleDirective = `Además de tus características como escritor, también debés integrar elementos estilísticos de los siguientes autores: ${authorNames}. Analizá sus patrones de lenguaje, estructura de frases, uso de metáforas, desarrollo de personajes, y la forma en que construyen la atmósfera. Fusioná estos elementos de manera coherente con tu estilo predefinido.`;
    styleExplanation = `La muestra de estilo se generó integrando elementos de los autores: ${authorNames}.`;
  } else {
    styleExplanation = `La muestra de estilo se generó sin influencias de autores específicos.`;
  }


  // Add Narrator Type and Narrative Technique to the explanation
  if (narratorType !== NarratorType.NONE) {
    styleExplanation += ` Se utilizó un **narrador en ${narratorType.toLowerCase()}**.`;
  }
  if (narrativeTechnique !== NarrativeTechnique.NONE) {
    styleExplanation += ` Se aplicó la técnica narrativa de **${narrativeTechnique.toLowerCase()}**.`;
  }
  styleExplanation += ` Se tuvo en cuenta el feedback proporcionado.`;


  const specificTaskInstruction = `Tu tarea es generar un breve fragmento de texto (aproximadamente 2-3 párrafos) que ejemplifique el estilo de escritura solicitado. El fragmento debe basarse en la idea inicial de la novela.
  No incluyas comentarios adicionales sobre las proporciones, solo el fragmento de texto narrativo.`;
  
  const systemInstruction = buildSystemInstruction(
    specificTaskInstruction,
    narratorType,
    narrativeTechnique,
    authorStyleDirective,
    feedback
  );

  const promptText = `Generá un fragmento de inicio para una novela basada en la siguiente idea: "${idea}".
  El fragmento debe tener entre 2 y 3 párrafos y mostrar el estilo de escritura solicitado.
  No incluyás ningún título de capítulo o comentarios adicionales, explicaciones, introducciones conversacionales (como "Claro, aquí tenés la muestra...", etc.) ni ningún texto que no sea parte de la novela misma. Asegurate de que el texto esté bien dividido en párrafos.`;

  const allUserParts: Part[] = [
    ...createReferenceParts(referenceDocs),
    { text: promptText }
  ];

  const contents: Content[] = [
    {
      role: 'user',
      parts: allUserParts,
    },
  ];

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: modelName,
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        maxOutputTokens: 500, // Sufficient for 2-3 paragraphs
        thinkingConfig: { thinkingBudget: 100 }, // Allocate thinking budget for flash model
        temperature: 0.8,
        topP: 0.9,
      },
    });

    // Safely access response.text, defaulting to an empty string if undefined
    const generatedText = (response.text || '').trim();
    if (!generatedText) {
      throw new Error("La API generó una muestra de estilo vacía. Intentá con una idea de novela diferente o más detallada.");
    }

    return { sample: generatedText, styleExplanation };
  } catch (error) {
    console.error("Error generating style sample:", error);
    throw new Error(`Failed to generate style sample: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function generateNovelOutline(
  idea: string,
  referenceDocs: ReferenceDocument[] = [],
  authorStylePreferences: AuthorStylePreference[] = [], // Reintroduced
  narratorType: NarratorType = NarratorType.NONE, // NEW
  narrativeTechnique: NarrativeTechnique = NarrativeTechnique.NONE, // NEW
  feedback: string = '',
  modelName: string = 'gemini-2.5-pro'
): Promise<NovelMetadata> {
  const ai = getAIInstance();
  
  let authorStyleDirective = '';
  if (authorStylePreferences.length > 0) {
    const authorNames = authorStylePreferences.map(p => p.authorName).join(', ');
    authorStyleDirective = `Considerá los elementos estilísticos de los siguientes autores al estructurar la narrativa general: ${authorNames}.`;
  }

  const specificTaskInstruction = `Tu tarea inicial es actuar como arquitecto narrativo. A partir de la idea proporcionada por el usuario, debés desarrollar una estructura detallada para una novela.
  Cada capítulo debe tener una extensión aproximada de 3000 palabras y terminar con un cliffhanger que intrigue al lector.
  La novela debe tener un mínimo de 35 capítulos.`;

  const systemInstruction = buildSystemInstruction(
    specificTaskInstruction,
    narratorType,
    narrativeTechnique,
    authorStyleDirective,
    feedback
  );

  const promptText = `Generá el esquema de una novela basado en la siguiente idea: "${idea}".
El esquema debe ser completo e incluir:
1.  Un título para la novela.
2.  Una logline concisa.
3.  Una lista de personajes principales con una breve descripción de sus motivaciones y arcos.
4.  Una descripción detallada del escenario principal.
5.  Posibles subtramas que enriquezcan la narrativa.
6.  Propuesta de número total de capítulos (mínimo 35).
7.  Propuesta de rango de palabras por capítulo (aproximadamente 3000 palabras).
8.  Una estructura de capítulos, donde cada capítulo tenga:
    a. Un número de capítulo.
    b. Un título (con la convención de capitalización indicada).
    c. Un resumen del capítulo completo.
    d. Un array de "eventos clave" para el capítulo.
    e. Una sugerencia de rango de palabras para el capítulo (aproximadamente 3000).
    f. Una descripción de la naturaleza del cliffhanger con el que debe terminar el capítulo.

El esquema debe tener un mínimo de 35 capítulos.

El formato de respuesta debe ser JSON.`;

  const allUserParts: Part[] = [
    ...createReferenceParts(referenceDocs),
    { text: promptText }
  ];

  const contents: Content[] = [
    {
      role: 'user',
      parts: allUserParts,
    },
  ];

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: modelName,
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            logline: { type: Type.STRING },
            characters: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ["name", "description"],
              },
            },
            setting: { type: Type.STRING },
            subplots: { type: Type.ARRAY, items: { type: Type.STRING } },
            totalChaptersCount: { type: Type.NUMBER }, // New field
            wordsPerChapterTarget: { type: Type.STRING }, // New field
            chapterOutlines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  chapterNumber: { type: Type.NUMBER },
                  title: { type: Type.STRING },
                  summary: { type: Type.STRING }, // Chapter summary
                  keyEvents: { type: Type.ARRAY, items: { type: Type.STRING } },
                  wordCountTarget: { type: Type.STRING }, // New field
                  cliffhanger: { type: Type.STRING }, // NEW: Cliffhanger description
                },
                required: ["chapterNumber", "title", "summary", "keyEvents", "wordCountTarget", "cliffhanger"],
              },
            },
          },
          required: ["title", "logline", "characters", "setting", "subplots", "totalChaptersCount", "wordsPerChapterTarget", "chapterOutlines"],
        },
        maxOutputTokens: 16000, // Increased for larger outlines with more chapters
        thinkingConfig: { thinkingBudget: 3000 }, // Allocate more budget for complex outline generation
      },
    });

    const jsonStr = (response.text || '').trim(); // Also handle potential undefined for JSON response
    const parsed = JSON.parse(jsonStr) as NovelMetadata;

    // Validate minimum chapters
    if (parsed.chapterOutlines.length < 35) {
      throw new Error(`El esquema de la novela debe tener al menos 35 capítulos. Solo se generaron ${parsed.chapterOutlines.length}.`);
    }

    return parsed;
  } catch (error) {
    console.error("Error generating novel outline:", error);
    throw new Error(`Failed to generate novel outline: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function generateChapterContent(
  novelMetadata: NovelMetadata,
  currentChapterOutline: ChapterOutline,
  previousChaptersContent: string[], // Content of previously approved chapters
  authorStylePreferences: AuthorStylePreference[] = [], // Reintroduced
  narratorType: NarratorType = NarratorType.NONE,
  narrativeTechnique: NarrativeTechnique = NarrativeTechnique.NONE,
  referenceDocs: ReferenceDocument[] = [],
  feedback: string = '',
  modelName: string = 'gemini-2.5-pro'
): Promise<string> {
  const ai = getAIInstance();
  const previousChaptersContext = previousChaptersContent.length > 0
    ? `Considerá los eventos y el contexto de los capítulos anteriores:\n${previousChaptersContent.map((s, i) => `--- Capítulo Anterior ${i + 1} ---\n${s}`).join('\n\n')}`
    : '';

  let authorStyleDirective = '';
  if (authorStylePreferences.length > 0) {
    const authorNames = authorStylePreferences.map(p => p.authorName).join(', ');
    authorStyleDirective = `Además de tus características como escritor, también debés integrar elementos estilísticos de los siguientes autores al escribir este capítulo: ${authorNames}. Analizá sus patrones de lenguaje, estructura de frases, uso de metáforas, desarrollo de personajes, y la forma en que construyen la atmósfera. Fusioná estos elementos de manera coherente con tu estilo predefinido.`;
  }

  const specificTaskInstruction = `Tu tarea es escribir un capítulo completo de una novela, adhiriéndote a las directrices estilísticas y de formato proporcionadas.

  Contexto de la novela:
  Título: ${novelMetadata.title}
  Logline: ${novelMetadata.logline}
  Personajes: ${novelMetadata.characters.map(c => `${c.name} (${c.description})`).join('; ')}
  Ambientación: ${novelMetadata.setting}
  Subtramas: ${novelMetadata.subplots.join('; ')}
  
  ${previousChaptersContext}`;

  const systemInstruction = buildSystemInstruction(
    specificTaskInstruction,
    narratorType,
    narrativeTechnique,
    authorStyleDirective,
    feedback
  );

  const chapterPromptText = `Escribí *únicamente* el contenido narrativo para el Capítulo ${currentChapterOutline.chapterNumber}.
  No incluyás el título del capítulo al inicio del capítulo, ni en el primer párrafo, ni en ninguna parte del contenido generado. Evitá cualquier comentario adicional, explicaciones, introducciones conversacionales (como "Claro, aquí tenés el capítulo...", "Aquí está la versión revisada...", etc.) ni ningún texto que no sea parte de la novela misma.
  
  Resumen del capítulo: ${currentChapterOutline.summary}
  Eventos específicos a incluir en este capítulo: ${currentChapterOutline.keyEvents.join(', ')}.

  Asegurate de que el estilo de escritura refleje el estilo descrito en la instrucción del sistema.
  Asegurá de incluir una pregunta retórica para el lector, invitándolo a la reflexión sobre el capítulo o temas filosóficos, como se indicó en las instrucciones de estilo.
  El capítulo debe tener aproximadamente 3000 palabras, usar rayas (em-dashes) para los diálogos en lugar de comillas.
  El texto debe ser en formato Markdown y estar bien dividido en párrafos para una fácil lectura. **Presta especial atención a que cada intervención en un diálogo esté en su propio párrafo, sin agrupar múltiples intervenciones.**
  Si decidís usar divisiones internas dentro del capítulo, utilizá cinco asteriscos (*****) en una línea separada y centrados para marcarlas.
  
  **CRÍTICO:** Este capítulo debe terminar con un cliffhanger que cumpla con la siguiente descripción: "${currentChapterOutline.cliffhanger}". Asegurate de que el final del capítulo deje al lector en suspenso y ansioso por el siguiente.`;

  const allUserParts: Part[] = [
    ...createReferenceParts(referenceDocs),
    { text: chapterPromptText }
  ];

  const contents: Content[] = [
    {
      role: 'user',
      parts: allUserParts,
    },
  ];

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: modelName,
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        maxOutputTokens: 8000, // Adjusted for ~3000 words + overhead (3000 words * 2.5 tokens/word = 7500 tokens)
        thinkingConfig: { thinkingBudget: 1500 }, // Allocate thinking budget for complex generation
        temperature: 0.9,
        topP: 0.95,
      },
    });

    return (response.text || ''); // Also handle potential undefined for chapter content
  } catch (error) {
    console.error(`Error al generar el Capítulo ${currentChapterOutline.chapterNumber}:`, error);
    throw new Error(`Error al generar el Capítulo ${currentChapterOutline.chapterNumber}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function checkConsistency(
  novelMetadata: NovelMetadata,
  chapters: Chapter[],
  modelName: string = 'gemini-2.5-pro'
): Promise<string> {
  const ai = getAIInstance();

  const systemInstruction = `Sos un editor y analista de historias altamente experimentado, con un ojo agudo para la coherencia narrativa y la consistencia de los personajes. Tu tarea es revisar una novela para identificar cualquier inconsistencia, contradicción en las acciones o motivaciones de los personajes, agujeros en la trama, o desviaciones de la ambientación establecida. Proporcioná un informe detallado en formato Markdown, resaltando cualquier problema encontrado y sugiriendo posibles soluciones. Si no encontrás inconsistencias significativas, indicalo claramente.`;

  const novelContext = `## Metadatos de la Novela\n
**Título:** ${novelMetadata.title}
**Logline:** ${novelMetadata.logline}
**Ambientación:** ${novelMetadata.setting}
**Personajes Principales:**\n${novelMetadata.characters.map(c => `- **${c.name}:** ${c.description}`).join('\n')}
**Subtramas:**\n${novelMetadata.subplots.length > 0 ? novelMetadata.subplots.map(sub => `- ${sub}`).join('\n') : 'Ninguna'}
`;

  // Collect content from all approved chapters
  const chaptersContent = chapters
      .filter(chapter => chapter.status === ChapterStatus.APPROVED)
      .map(chapter => `### Capítulo ${chapter.chapterNumber}: ${chapter.title}\n${chapter.content}`)
      .join('\n\n---\n\n');

  const promptText = `Por favor, analizá la siguiente novela para verificar su consistencia interna. Prestá especial atención a:
-   Coherencia de la trama entre capítulos.
-   Consistencia en las acciones, motivaciones y desarrollo de los personajes.
-   Ausencia de agujeros argumentales.
-   Adhesión a la ambientación y reglas del mundo establecido.
-   Cualquier contradicción o información errónea.
-   La efectividad y coherencia de los cliffhangers al final de cada capítulo.

Aquí tenés los metadatos de la novela y el contenido de los capítulos aprobados hasta ahora:

${novelContext}

${chaptersContent}

Generá un reporte de consistencia en formato Markdown, con encabezados claros para cada sección (Ej: "Problemas de Trama", "Consistencia de Personajes", "Coherencia de Cliffhangers", "Sugerencias Generales"). Si la novela es consistente, simplemente indicalo.`;

  const allUserParts: Part[] = [
    { text: promptText }
  ];

  const contents: Content[] = [
    {
      role: 'user',
      parts: allUserParts,
    },
  ];

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: modelName,
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        maxOutputTokens: 5000, // Sufficient for a detailed report
        thinkingConfig: { thinkingBudget: 1000 }, // Allocate thinking budget for analysis
        temperature: 0.7,
        topP: 0.9,
      },
    });

    return (response.text || ''); // Also handle potential undefined for consistency report
  } catch (error) {
    console.error("Error al verificar la consistencia:", error);
    throw new Error(`Error al verificar la consistencia: ${error instanceof Error ? error.message : String(error)}`);
  }
}