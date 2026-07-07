import pptxgen from "pptxgenjs";

async function test() {
  const pres = new pptxgen();
  pres.defineLayout({ name: "CUSTOM", width: 10, height: 5.625 });
  pres.layout = "CUSTOM";

  // Define theme colors
  const themeColors = {
    bg: "1A1A2E",
    title: "FFFFFF",
    text: "E0E0E0",
    accent: "0A84FF",
    accentBg: "252542"
  };

  // 1. Title Slide
  const slide1 = pres.addSlide();
  slide1.background = { color: themeColors.bg };

  // Add decorative shape
  slide1.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.3,
    h: 5.625,
    fill: { color: themeColors.accent }
  });

  slide1.addText("AI Revolution in 2026", {
    x: 1.0,
    y: 1.8,
    w: 8.0,
    h: 1.2,
    fontSize: 44,
    bold: true,
    color: themeColors.title,
    fontFace: "Arial"
  });

  slide1.addText("How agentic AI is transforming software engineering", {
    x: 1.0,
    y: 3.0,
    w: 8.0,
    h: 0.8,
    fontSize: 20,
    color: themeColors.accent,
    fontFace: "Arial"
  });

  slide1.addText("Presented by Coder Agent", {
    x: 1.0,
    y: 4.5,
    w: 8.0,
    h: 0.5,
    fontSize: 14,
    color: themeColors.text,
    fontFace: "Arial"
  });

  // 2. Bullet Slide
  const slide2 = pres.addSlide();
  slide2.background = { color: themeColors.bg };

  // Slide Title
  slide2.addText("Key Capabilities", {
    x: 0.8,
    y: 0.5,
    w: 8.4,
    h: 0.8,
    fontSize: 32,
    bold: true,
    color: themeColors.title,
    fontFace: "Arial"
  });

  // Slide Bullets
  const bullets = [
    { text: "Autonomous planning & execution", options: { bullet: true, color: themeColors.text, fontSize: 16 } },
    { text: "Dynamic tool usage for code writing & shell execution", options: { bullet: true, color: themeColors.text, fontSize: 16 } },
    { text: "Self-correction and error debugging loop", options: { bullet: true, color: themeColors.text, fontSize: 16 } },
    { text: "Interactive REPL and chat experience", options: { bullet: true, color: themeColors.text, fontSize: 16 } }
  ];

  slide2.addText(bullets, {
    x: 0.8,
    y: 1.5,
    w: 8.4,
    h: 3.5,
    fontFace: "Arial",
    lineSpacing: 28
  });

  await pres.writeFile({ fileName: "scratch/test_presentation.pptx" });
  console.log("Successfully generated test pptx!");
}

test().catch(err => console.error(err));
