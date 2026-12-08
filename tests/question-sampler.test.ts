import assert from "node:assert/strict";
import test from "node:test";
import { sampleInterviewQuestions } from "../src/lib/interview/question-sampler";

test("returns all questions unchanged when bank size <= targetCount", () => {
  const bank = Array.from({ length: 6 }, (_, i) => ({
    id: `q${i}`,
    type: i === 4 ? "CODING" : "OPEN_ENDED",
    text: `Question ${i}`,
  }));
  const sampled = sampleInterviewQuestions(bank, 7);
  assert.equal(sampled.length, 6);
  assert.deepEqual(sampled, bank);
});

test("samples targetCount questions, keeps first/last, and guarantees a CODING question", () => {
  const bank = Array.from({ length: 35 }, (_, i) => ({
    id: `q${i}`,
    type: i === 12 || i === 24 ? "CODING" : "OPEN_ENDED",
    text: `Question ${i}`,
  }));

  for (let run = 0; run < 10; run++) {
    const sampled = sampleInterviewQuestions(bank, 7);
    assert.equal(sampled.length, 7);
    assert.equal(sampled[0].id, "q0");
    assert.equal(sampled[sampled.length - 1].id, "q34");
    assert.ok(
      sampled.some((q) => q.type === "CODING"),
      "Sampled questions must include at least one CODING question",
    );
    const uniqueIds = new Set(sampled.map((q) => q.id));
    assert.equal(uniqueIds.size, 7, "Sampled questions must be unique");
  }
});
