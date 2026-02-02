const MODEL = "gemini-3-flash-preview";

export async function askGemini(prompt: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    },
  );

  const data = await res;
  if (data.ok === false) {
    const errorDetails = await data.json();
    console.error("Gemini error details:", errorDetails);
  }
  console.log("Gemini response:", JSON.stringify(data));

  const json = await data.json();
  return json.candidates[0].content.parts[0].text;
}
