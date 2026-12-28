/* Pure material takeoff helpers for the browser and synthetic tests. */
((root, factory) => {
  root.RohrRunnerMaterials = factory();
})(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  function teePositions(nodes, edges, rows, types, diameterOf) {
    const byEdge = new Map(rows.map(row => [`${row.edgeId}:${row.type}`, row]));
    const tees = [],
      reducers = [];
    for (const node of nodes.filter(item => item.type === 'junction')) {
      const incident = edges.filter(edge => edge.from === node.id || edge.to === node.id);
      for (const type of types) {
        const diameters = incident
          .map(edge => byEdge.get(`${edge.id}:${type}`))
          .filter(Boolean)
          .map(diameterOf);
        if (diameters.length < 3 || diameters.some(diameter => !(diameter > 0))) continue;
        const outerMm = Math.max(...diameters);
        tees.push({diameterMm: outerMm, value: 1});
        for (const innerMm of diameters) {
          if (innerMm < outerMm) reducers.push({outerMm, innerMm, value: 1});
        }
      }
    }
    return {tees, reducers};
  }

  // Eine doppelte Steigleitung zweigt unten vom Saugrohr ab und mündet oben wieder ein: zwei T-Stücke in der Größe
  // des Saugrohrs mit den nötigen Reduzierungen, dazu ein Ölsiphon am Fuß der großen Leitung.
  function doubleRiserFittings(rows, diameterOf) {
    const tees = [],
      reducers = [],
      siphons = [];
    for (const row of rows) {
      if (!row.riserDouble || !(Number(row.riserLengthM) > 0)) continue;
      const outerMm = diameterOf(row),
        smallMm = diameterOf({...row, sizeId: row.riserSizeId}),
        largeMm = diameterOf({...row, sizeId: row.riserLargeSizeId});
      if (![outerMm, smallMm, largeMm].every(diameter => diameter > 0)) continue;
      for (let i = 0; i < 2; i++) {
        tees.push({diameterMm: outerMm, value: 1});
        for (const innerMm of [smallMm, largeMm]) if (innerMm < outerMm) reducers.push({outerMm, innerMm, value: 1});
      }
      siphons.push({diameterMm: largeMm, value: 1});
    }
    return {tees, reducers, siphons};
  }

  return {teePositions, doubleRiserFittings};
});
