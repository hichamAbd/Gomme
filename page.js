const say = document.getElementById("demo-say");
const again = document.getElementById("again");
const blocks = [...document.querySelectorAll(".demo .b")];
for (const b of blocks) {
  b.addEventListener("click", () => {
    b.classList.add("wipe");
    b.disabled = true;
    setTimeout(() => {
      b.style.visibility = "hidden";
      const left = blocks.filter((x) => !x.disabled).length;
      say.textContent = left ? "Gone. On a real site, it stays gone." : "Just the text. That's the idea.";
      again.hidden = false;
    }, 340);
  });
}
again.addEventListener("click", () => {
  for (const b of blocks) {
    b.classList.remove("wipe");
    b.disabled = false;
    b.style.visibility = "";
  }
  say.textContent = "Try it: click something on this page.";
  again.hidden = true;
});
const copy = document.getElementById("copy");
copy.addEventListener("click", async () => {
  await navigator.clipboard.writeText(document.getElementById("message").textContent);
  copy.textContent = "Copied";
  setTimeout(() => (copy.textContent = "Copy"), 2000);
});
