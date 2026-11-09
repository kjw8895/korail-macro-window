// korail-macro/src/prompt.js 포팅, 변경 없음. cli-adapter.js 전용 — core/는 이걸 모른다.
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');

let rl = null;

function getInterface() {
  if (!rl) rl = readline.createInterface({ input: stdin, output: stdout });
  return rl;
}

async function ask(question) {
  return (await getInterface().question(question)).trim();
}

function closePrompt() {
  if (rl) {
    rl.close();
    rl = null;
  }
}

module.exports = { ask, closePrompt };
