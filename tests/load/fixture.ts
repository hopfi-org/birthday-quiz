import sharp from "sharp";

export const QUIZ_TITLE = "Load test party";
export const HOST_PASSWORD = "loadtest-1234";

export interface FixtureQuestion {
  text: string;
  options: string[];
  correctIndex: number;
}

/** The predefined multiple-choice Questions; cycled with a number suffix when LOAD_QUESTIONS asks for more. */
const QUESTIONS: FixtureQuestion[] = [
  { text: "In which city was the Subject born?", options: ["Munich", "Kempten", "Augsburg", "Ulm"], correctIndex: 1 },
  { text: "What was the Subject's first job?", options: ["Paperboy", "Waiter", "Lifeguard"], correctIndex: 0 },
  { text: "Which instrument did the Subject learn as a child?", options: ["Piano", "Trumpet", "Accordion", "Drums"], correctIndex: 2 },
  { text: "What is the Subject's favourite cake?", options: ["Black Forest", "Cheesecake", "Apple strudel", "Carrot cake"], correctIndex: 0 },
  { text: "How many siblings does the Subject have?", options: ["None", "One", "Two", "Three"], correctIndex: 2 },
  { text: "Which country did the Subject visit first?", options: ["Italy", "Austria", "France"], correctIndex: 1 },
  { text: "What was the Subject's first car?", options: ["VW Golf", "Opel Corsa", "Fiat Panda", "Ford Fiesta"], correctIndex: 3 },
  { text: "Which sport does the Subject watch most?", options: ["Football", "Skiing", "Tennis", "Ice hockey"], correctIndex: 1 },
  { text: "What is the Subject's go-to karaoke song?", options: ["Bohemian Rhapsody", "Atemlos", "Dancing Queen"], correctIndex: 2 },
  { text: "Where did the Subject spend their honeymoon?", options: ["Lake Garda", "Mallorca", "Iceland", "New York"], correctIndex: 0 },
  { text: "Which pet did the Subject have as a kid?", options: ["Hamster", "Dog", "Cat", "Budgie"], correctIndex: 3 },
  { text: "What is the Subject's least favourite vegetable?", options: ["Brussels sprouts", "Spinach", "Kale"], correctIndex: 0 },
  { text: "How did the Subject break their arm?", options: ["Skiing", "Falling off a bike", "Climbing a tree", "Never did"], correctIndex: 2 },
  { text: "Which film can the Subject quote by heart?", options: ["Dinner for One", "Star Wars", "Ghostbusters", "Amélie"], correctIndex: 0 },
  { text: "What time does the Subject usually get up on Sundays?", options: ["6:00", "8:00", "10:00", "Noon"], correctIndex: 1 },
];

export function fixtureQuestions(count: number): FixtureQuestion[] {
  return Array.from({ length: count }, (_, i) => {
    const q = QUESTIONS[i % QUESTIONS.length];
    const round = Math.floor(i / QUESTIONS.length);
    return round === 0 ? q : { ...q, text: `${q.text} (${round + 1})` };
  });
}

const COLOURS = ["#c82864", "#2864c8", "#28a064", "#e0a020", "#7040c0", "#20a0b0"];

/** 1–2 small generated photos for the n-th Question with Pictures (generated, so the repo holds no binary fixtures). */
export async function fixturePictures(n: number): Promise<Buffer[]> {
  const sizes: [number, number][] = n % 2 === 0 ? [[800, 600], [600, 800]] : [[800, 600]];
  return Promise.all(
    sizes.map(([width, height], i) =>
      sharp({ create: { width, height, channels: 3, background: COLOURS[(n + i) % COLOURS.length] } })
        .jpeg({ quality: 80 })
        .toBuffer(),
    ),
  );
}
