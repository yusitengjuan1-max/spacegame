// 宇宙冒険ゲーム ホーム画面

const home = document.getElementById("home");
const movieScreen = document.getElementById("movieScreen");
const examScreen = document.getElementById("examScreen");

const startButton = document.getElementById("startButton");
const skipButton = document.getElementById("skipButton");
const storyMovie = document.getElementById("storyMovie");

let examStarted = false;

// ゲーム開始
startButton.addEventListener("click", () => {
  home.style.display = "none";

  // ムービーは後で実装するので、今は試験へ直行
  startExam();
});

// ムービー終了
storyMovie.addEventListener("ended", startExam);

// スキップ
skipButton.addEventListener("click", startExam);

// 試験開始
async function startExam() {
  if (examStarted) return;

  examStarted = true;

  storyMovie.pause();

  movieScreen.style.display = "none";
  examScreen.style.display = "block";

  try {
    const exam = await import("./exam.js?v=2");
    exam.startExamGame();

    console.log("選抜試験開始！");
  } catch (error) {
    console.error("試験の起動に失敗:", error);
    examScreen.textContent = "試験の読み込みに失敗しました";
    examStarted = false;
  }
}
