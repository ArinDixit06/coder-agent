const apiKey = process.env.GEMINI_API_KEY || "AIzaSy..."; // Replace or use environment variable
const models = ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"];

console.log("Testing Gemini OpenAI compatibility endpoint directly via fetch...");

for (const model of models) {
  console.log(`Testing model: ${model}...`);
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: "user", content: "Say hello in a single short sentence!" }]
      })
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`HTTP ${response.status}: ${text}`);
    }

    const data = await response.json();
    console.log(`✓ Success: ${data.choices[0].message.content}`);
    break;
  } catch (err) {
    console.error(`✗ Error for ${model}: ${err.message}`);
  }
}
