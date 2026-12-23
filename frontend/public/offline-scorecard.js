const byId = (id) =>
  document.getElementById(id);

function setText(id, value) {
  byId(id).textContent = String(value);
}

function renderSnapshot() {
  let snapshot;

  try {
    snapshot = JSON.parse(
      localStorage.getItem(
        'krikbuzz-offline-scorecard-v1'
      ) || 'null'
    );
  } catch {
    snapshot = null;
  }

  if (
    snapshot?.version !== 1 ||
    !Number.isInteger(snapshot.runs) ||
    !Number.isInteger(snapshot.wickets) ||
    !Number.isSafeInteger(snapshot.asOfSeq) ||
    !Number.isFinite(snapshot.runRate) ||
    !Number.isFinite(
      Date.parse(snapshot.savedAt)
    )
  ) {
    byId('empty').hidden = false;
    return;
  }

  setText('title', snapshot.title);
  setText('team', snapshot.battingTeam);

  setText(
    'score',
    `${snapshot.runs}/${snapshot.wickets}`
  );

  setText(
    'overs',
    `${snapshot.overs}/${snapshot.oversLimit}`
  );

  setText(
    'run-rate',
    snapshot.runRate.toFixed(2)
  );

  setText(
    'sequence',
    `#${snapshot.asOfSeq}`
  );

  setText(
    'opponent',
    `Bowling: ${snapshot.bowlingTeam}`
  );

  setText(
    'cycle',
    `Cycle ${snapshot.cycle} | Innings ${snapshot.innings}`
  );

  setText(
    'snapshot-time',
    `Last saved: ${
      new Date(
        snapshot.savedAt
      ).toLocaleString()
    }`
  );

  if (snapshot.targetRuns !== null) {
    setText(
      'target',
      `Target: ${snapshot.targetRuns}. ` +
      `${snapshot.remainingRuns} runs needed ` +
      `from ${snapshot.remainingBalls} balls.`
    );
  }

  byId('scorecard').hidden = false;
}

renderSnapshot();
