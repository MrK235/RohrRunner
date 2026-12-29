/* Bestätigung auffälliger Steigleitungen durch den Projektanten. Der Solver meldet weiterhin jede Überschreitung;
   dieses Modul entscheidet nur, welche Meldungen bereits geprüft sind. Reine Funktionen ohne Oberfläche. */
(function (root) {
  'use strict';
  // Zu langsam (Ölrückführung) oder zu schnell: Beides betrifft die Steigleitung, nicht das Rohr der Strecke.
  const ISSUES = ['oil-return', 'riser-velocity'];
  // Änderungen an anderer Stelle verschieben Drücke und damit Geschwindigkeiten geringfügig.
  const TOLERANCE_MS = 0.1;
  const riserIssues = (edgeId, result) =>
    (result?.issues || []).filter(issue => ISSUES.includes(issue.type) && issue.edgeId === edgeId);
  function design(edgeId, result) {
    const row = result?.rows?.find(item => item.edgeId === edgeId && item.type === 'suction');
    if (!(row?.riserLengthM > 0)) return null;
    return {
      double: Boolean(row.riserDouble),
      sizeId: row.riserSizeId || null,
      largeSizeId: (row.riserDouble && row.riserLargeSizeId) || null,
      lengthM: row.riserLengthM
    };
  }
  // Hält fest, was bestätigt wird: Ausführung und Meldungen mit Wert und Grenze. null ohne Meldung.
  function record(edgeId, result) {
    const built = design(edgeId, result),
      issues = riserIssues(edgeId, result);
    if (!built || !issues.length) return null;
    return {
      ...built,
      issues: issues.map(({type, severity, value, limit, partLoad}) => ({
        type,
        severity,
        value,
        limit,
        ...(partLoad ? {partLoad: true} : {})
      }))
    };
  }
  function accepted(issue, confirmed) {
    if (
      issue.type !== confirmed?.type ||
      ![issue.value, issue.limit, confirmed.value, confirmed.limit].every(Number.isFinite) ||
      (issue.severity === 'critical' && confirmed.severity !== 'critical') ||
      // Was nur bei Teillast bestätigt ist, gilt nicht für den Auslegungsfall.
      (confirmed.partLoad && !issue.partLoad)
    )
      return false;
    // Positiv heißt: weiter von der Grenze entfernt oder strenger bewertet als bestätigt.
    const direction = issue.type === 'oil-return' ? -1 : 1;
    return (
      direction * (issue.value - confirmed.value) <= TOLERANCE_MS + 1e-9 &&
      direction * (confirmed.limit - issue.limit) <= 1e-9
    );
  }
  // Gilt eine gespeicherte Bestätigung für dieses Ergebnis? Nur bei gleicher Ausführung und nicht schlechteren Werten.
  function covers(review, edgeId, result) {
    const built = design(edgeId, result),
      issues = riserIssues(edgeId, result);
    return Boolean(
      built &&
      issues.length &&
      Array.isArray(review?.issues) &&
      Boolean(review.double) === built.double &&
      (review.sizeId || null) === built.sizeId &&
      (review.largeSizeId || null) === built.largeSizeId &&
      Math.abs(review.lengthM - built.lengthM) < 1e-6 &&
      issues.every(issue => review.issues.some(confirmed => accepted(issue, confirmed)))
    );
  }
  // Gesamtstand eines Ergebnisses: valid = alles in den Grenzen, reviewed = nur bestätigte Meldungen, open = zu prüfen.
  function assess(edges, result) {
    const issues = result?.issues || [],
      reviewed = new Set((edges || []).filter(edge => covers(edge.riserReview, edge.id, result)).map(edge => edge.id)),
      isConfirmed = issue => ISSUES.includes(issue.type) && reviewed.has(issue.edgeId),
      confirmed = issues.filter(isConfirmed),
      open = issues.filter(issue => !isConfirmed(issue));
    return {
      open,
      confirmed,
      state:
        open.length || (result?.valid === false && !issues.length) ? 'open' : confirmed.length ? 'reviewed' : 'valid'
    };
  }
  // Eine bestätigte Meldung nennt nur noch die Feststellung, nicht mehr die Aufforderung zum Prüfen.
  const statement = text => String(text || '').replace(/(?::| –)? Ölrückführung prüfen(\.$)?/, '');
  root.RohrRunnerRiserReview = {ISSUES, record, covers, assess, statement};
})(window);
