/* Pure editor helpers shared by the browser UI and Node.js tests. */
((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.RohrRunnerEditor = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
  'use strict';

  const EPSILON = 1e-6;
  const close = (a, b, tolerance = EPSILON) =>
    Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y)) <= tolerance;
  const clonePoint = point => ({x: Number(point.x), y: Number(point.y)});

  function parseDecimal(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    const source = String(value ?? '')
      .trim()
      .replace(/\s/g, '');
    if (!source) return NaN;
    const lastComma = source.lastIndexOf(','),
      lastDot = source.lastIndexOf('.');
    let normalized = source;
    if (lastComma >= 0 && lastDot >= 0) {
      const decimal = lastComma > lastDot ? ',' : '.';
      normalized = decimal === ',' ? source.replace(/\./g, '').replace(',', '.') : source.replace(/,/g, '');
    } else if (lastComma >= 0) normalized = source.replace(',', '.');
    const result = Number(normalized);
    return Number.isFinite(result) ? result : NaN;
  }

  function orthogonalPath(from, to, preferAxis = 'x') {
    const a = clonePoint(from),
      b = clonePoint(to);
    if (close(a, b)) return [];
    if (Math.abs(a.x - b.x) <= EPSILON || Math.abs(a.y - b.y) <= EPSILON) return [b];
    return preferAxis === 'y' ? [{x: a.x, y: b.y}, b] : [{x: b.x, y: a.y}, b];
  }

  function chooseAxis(from, to) {
    return Math.abs(Number(to.x) - Number(from.x)) >= Math.abs(Number(to.y) - Number(from.y)) ? 'x' : 'y';
  }

  function commitCorner(points, pointer, axis = null) {
    if (!Array.isArray(points) || !points.length) throw new Error('Ein Leitungsstart ist erforderlich.');
    const route = points.map(clonePoint),
      last = route.at(-1),
      activeAxis = axis || chooseAxis(last, pointer);
    const corner = activeAxis === 'x' ? {x: Number(pointer.x), y: last.y} : {x: last.x, y: Number(pointer.y)};
    if (!close(last, corner)) route.push(corner);
    return {points: route, axis: activeAxis === 'x' ? 'y' : 'x'};
  }

  function finishOrthogonal(points, target, axis = null) {
    if (!Array.isArray(points) || !points.length) throw new Error('Ein Leitungsstart ist erforderlich.');
    const route = points.map(clonePoint),
      last = route.at(-1);
    route.push(...orthogonalPath(last, target, axis || chooseAxis(last, target)));
    return dedupe(route);
  }

  function selfConflict(route) {
    for (let i = 2; i < route.length; i++) {
      const a = route[i - 2],
        b = route[i - 1],
        c = route[i];
      if (pointOnSegment(c, a, b) || pointOnSegment(a, b, c)) return true;
    }
    for (let i = 1; i < route.length; i++)
      for (let j = i + 2; j < route.length; j++) {
        const a = route[i - 1],
          b = route[i],
          c = route[j - 1],
          d = route[j];
        if (
          segmentIntersection(a, b, c, d) ||
          pointOnSegment(a, c, d) ||
          pointOnSegment(b, c, d) ||
          pointOnSegment(c, a, b) ||
          pointOnSegment(d, a, b)
        )
          return true;
      }
    return false;
  }

  // Keep committed corners; try simple detours before searching a coordinate grid.
  function finishPipeRoute(points, target, axis, network) {
    const preferred = finishOrthogonal(points, target, axis);
    const last = points.at(-1);
    const chosen = axis || chooseAxis(last, target);
    const alternative = finishOrthogonal(points, target, chosen === 'x' ? 'y' : 'x');
    const paths = network.edges.map(
      edge => edge.points || [network.nodes.find(n => n.id === edge.from), network.nodes.find(n => n.id === edge.to)]
    );
    const overlaps = route =>
      route.slice(1).some((q, i) =>
        paths.some(
          path =>
            path &&
            path.slice(1).some((t, j) => {
              const p = route[i],
                r = path[j];
              if (!p || !q || !r || !t) return false;
              return [
                ['x', 'y'],
                ['y', 'x']
              ].some(
                ([along, fixed]) =>
                  Math.abs(p[fixed] - q[fixed]) <= EPSILON &&
                  Math.abs(r[fixed] - t[fixed]) <= EPSILON &&
                  Math.abs(p[fixed] - r[fixed]) <= EPSILON &&
                  Math.min(Math.max(p[along], q[along]), Math.max(r[along], t[along])) -
                    Math.max(Math.min(p[along], q[along]), Math.min(r[along], t[along])) >
                    EPSILON
              );
            })
        )
      );
    if (!overlaps(preferred) && !selfConflict(preferred)) return preferred;
    if (!overlaps(alternative) && !selfConflict(alternative)) return alternative;

    // A completely duplicated straight pipe is an explicit duplicate, not a
    // request to invent a parallel connection between the same endpoints.
    if (
      (Math.abs(last.x - target.x) <= EPSILON || Math.abs(last.y - target.y) <= EPSILON) &&
      paths.some(
        path =>
          path &&
          path
            .slice(1)
            .some(
              (end, i) => path[i] && end && pointOnSegment(last, path[i], end) && pointOnSegment(target, path[i], end)
            )
      )
    )
      return preferred;

    const step = Math.max(10, Math.min(40, Math.max(Math.abs(last.x - target.x), Math.abs(last.y - target.y)) / 4));
    const coordinates = (a, b) => [...new Set([(a + b) / 2, a - step, a + step, b - step, b + step])];
    const xs = coordinates(last.x, target.x),
      ys = coordinates(last.y, target.y),
      candidates = [];
    const add = bends => {
      const route = dedupe([...points, ...bends, target]);
      if (!isOrthogonal(route) || overlaps(route) || selfConflict(route)) return;
      const length = route
        .slice(1)
        .reduce((sum, p, i) => sum + Math.abs(p.x - route[i].x) + Math.abs(p.y - route[i].y), 0);
      candidates.push({route, length});
    };
    for (const x of xs)
      add([
        {x, y: last.y},
        {x, y: target.y}
      ]);
    for (const y of ys)
      add([
        {x: last.x, y},
        {x: target.x, y}
      ]);
    for (const x of xs)
      for (const y of ys) {
        add([
          {x, y: last.y},
          {x, y},
          {x: target.x, y}
        ]);
        add([
          {x: last.x, y},
          {x, y},
          {x, y: target.y}
        ]);
      }
    candidates.sort((a, b) => a.length - b.length || a.route.length - b.route.length);
    if (candidates.length) return candidates[0].route;
    if (overlaps(points)) return preferred;

    // Pipes only block collinear overlap; perpendicular crossings remain free.
    // Midpoints between pipe coordinates provide additional free routing lanes.
    const coordinatesFor = key => {
      const values = [last[key], target[key]];
      for (const path of paths)
        for (const point of path || []) if (point && Number.isFinite(point[key])) values.push(Number(point[key]));
      for (const point of points) values.push(Number(point[key]));
      const sorted = [...new Set(values)].sort((a, b) => a - b),
        lanes = [...sorted, sorted[0] - step, sorted.at(-1) + step];
      for (let i = 1; i < sorted.length; i++)
        if (sorted[i] - sorted[i - 1] > EPSILON * 4) lanes.push((sorted[i] + sorted[i - 1]) / 2);
      return [...new Set(lanes)].sort((a, b) => a - b);
    };
    const gridX = coordinatesFor('x'),
      gridY = coordinatesFor('y');
    // Keep interactive preview responsive on exceptionally large drawings.
    if (gridX.length * gridY.length > 100000) return preferred;
    const vertical = gridX.map(() => []),
      horizontal = gridY.map(() => []);
    const indexSegment = (grid, buckets, fixed, lo, hi) => {
      let left = 0,
        right = grid.length;
      while (left < right) {
        const mid = (left + right) >> 1;
        if (grid[mid] < fixed - EPSILON) left = mid + 1;
        else right = mid;
      }
      for (let i = left; i < grid.length && grid[i] <= fixed + EPSILON; i++) buckets[i].push([lo, hi]);
    };
    for (const path of paths)
      for (let i = 1; i < (path?.length || 0); i++) {
        const a = path[i - 1],
          b = path[i];
        if (!a || !b) continue;
        if (Math.abs(a.x - b.x) <= EPSILON && Math.abs(a.y - b.y) > EPSILON)
          indexSegment(gridX, vertical, a.x, Math.min(a.y, b.y), Math.max(a.y, b.y));
        if (Math.abs(a.y - b.y) <= EPSILON && Math.abs(a.x - b.x) > EPSILON)
          indexSegment(gridY, horizontal, a.y, Math.min(a.x, b.x), Math.max(a.x, b.x));
      }
    const startX = gridX.indexOf(Number(last.x)),
      startY = gridY.indexOf(Number(last.y));
    const goalX = gridX.indexOf(Number(target.x)),
      goalY = gridY.indexOf(Number(target.y));
    const heap = [],
      best = new Map();
    const compare = (a, b) => a.score - b.score || a.bends - b.bends;
    const push = item => {
      let i = heap.push(item) - 1;
      while (i) {
        const p = (i - 1) >> 1;
        if (compare(heap[p], item) <= 0) break;
        heap[i] = heap[p];
        i = p;
      }
      heap[i] = item;
    };
    const pop = () => {
      const first = heap[0],
        item = heap.pop();
      if (heap.length) {
        let i = 0;
        while (i * 2 + 1 < heap.length) {
          let child = i * 2 + 1;
          if (child + 1 < heap.length && compare(heap[child + 1], heap[child]) < 0) child++;
          if (compare(item, heap[child]) <= 0) break;
          heap[i] = heap[child];
          i = child;
        }
        heap[i] = item;
      }
      return first;
    };
    const keyOf = (x, y, d) => `${x},${y},${d}`;
    const crossesPrefix = (a, b) =>
      points.slice(1).some((end, i) => {
        const start = points[i],
          intersection = segmentIntersection(a, b, start, end);
        if (intersection && !(close(a, last) && close(intersection, last))) return true;
        if (pointOnSegment(start, a, b) && !(close(a, last) && close(start, last))) return true;
        if (pointOnSegment(end, a, b) && !(close(a, last) && close(end, last))) return true;
        if (pointOnSegment(b, start, end) && !close(b, last)) return true;
        // Collinear departure back along the committed segment is retracing.
        return pointOnSegment(a, start, end) && pointOnSegment(b, start, end) && !close(a, b);
      });
    const start = {
      x: startX,
      y: startY,
      dir: 2,
      length: 0,
      bends: 0,
      score: Math.abs(last.x - target.x) + Math.abs(last.y - target.y),
      previous: null
    };
    best.set(keyOf(start.x, start.y, start.dir), start);
    push(start);
    let visited = 0;
    while (heap.length && visited++ < 12000) {
      const current = pop();
      if (best.get(keyOf(current.x, current.y, current.dir)) !== current) continue;
      if (current.x === goalX && current.y === goalY) {
        const tail = [];
        for (let item = current; item.previous; item = item.previous) tail.push({x: gridX[item.x], y: gridY[item.y]});
        tail.reverse();
        const compressed = [];
        for (const point of [clonePoint(last), ...tail]) {
          while (compressed.length >= 2) {
            const a = compressed.at(-2),
              b = compressed.at(-1);
            if ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y)) compressed.pop();
            else break;
          }
          compressed.push(point);
        }
        add(compressed.slice(1, -1));
        return candidates[0]?.route || preferred;
      }
      for (const [dx, dy, dir] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 1],
        [0, -1, 1]
      ]) {
        const x = current.x + dx,
          y = current.y + dy;
        if (x < 0 || y < 0 || x >= gridX.length || y >= gridY.length) continue;
        const a = {x: gridX[current.x], y: gridY[current.y]},
          b = {x: gridX[x], y: gridY[y]};
        const blocked = (dir === 0 ? horizontal[current.y] : vertical[current.x]).some(
          ([lo, hi]) =>
            Math.min(dir === 0 ? Math.max(a.x, b.x) : Math.max(a.y, b.y), hi) -
              Math.max(dir === 0 ? Math.min(a.x, b.x) : Math.min(a.y, b.y), lo) >
            EPSILON
        );
        if (blocked || crossesPrefix(a, b)) continue;
        const length = current.length + Math.abs(a.x - b.x) + Math.abs(a.y - b.y),
          bends = current.bends + (current.dir !== 2 && current.dir !== dir ? 1 : 0),
          key = keyOf(x, y, dir),
          old = best.get(key);
        if (old && (old.length < length - EPSILON || (Math.abs(old.length - length) <= EPSILON && old.bends <= bends)))
          continue;
        const item = {
          x,
          y,
          dir,
          length,
          bends,
          score: length + Math.abs(b.x - target.x) + Math.abs(b.y - target.y),
          previous: current
        };
        best.set(key, item);
        push(item);
      }
    }
    return preferred;
  }

  function dedupe(points) {
    return points.map(clonePoint).filter((point, index, all) => !index || !close(point, all[index - 1]));
  }

  function isOrthogonal(points) {
    return (
      Array.isArray(points) &&
      points.slice(1).every((point, index) => {
        const previous = points[index];
        return Math.abs(point.x - previous.x) <= EPSILON || Math.abs(point.y - previous.y) <= EPSILON;
      })
    );
  }

  function pointOnSegment(point, a, b, tolerance = EPSILON) {
    const p = clonePoint(point),
      start = clonePoint(a),
      end = clonePoint(b);
    if (Math.abs(start.x - end.x) <= tolerance) {
      return (
        Math.abs(p.x - start.x) <= tolerance &&
        p.y >= Math.min(start.y, end.y) - tolerance &&
        p.y <= Math.max(start.y, end.y) + tolerance
      );
    }
    if (Math.abs(start.y - end.y) <= tolerance) {
      return (
        Math.abs(p.y - start.y) <= tolerance &&
        p.x >= Math.min(start.x, end.x) - tolerance &&
        p.x <= Math.max(start.x, end.x) + tolerance
      );
    }
    return false;
  }

  function segmentIntersection(a, b, c, d) {
    const abVertical = Math.abs(a.x - b.x) <= EPSILON,
      cdVertical = Math.abs(c.x - d.x) <= EPSILON;
    if (abVertical === cdVertical) return null;
    const verticalA = abVertical ? a : c,
      verticalB = abVertical ? b : d;
    const horizontalA = abVertical ? c : a,
      horizontalB = abVertical ? d : b;
    const point = {x: Number(verticalA.x), y: Number(horizontalA.y)};
    return pointOnSegment(point, verticalA, verticalB) && pointOnSegment(point, horizontalA, horizontalB)
      ? point
      : null;
  }

  // Höchste vergebene Nummer + 1, damit nach dem Löschen kein Name doppelt vorkommt.
  function nextName(nodes, type) {
    const prefix = type === 'junction' ? 'T-' : 'Kühlstelle ',
      numbers = nodes
        .filter(node => node.name?.startsWith(prefix))
        .map(node => Number(node.name.slice(prefix.length)) || 0),
      next = String(Math.max(0, ...numbers) + 1);
    return prefix + (type === 'junction' ? next : next.padStart(2, '0'));
  }

  function nearestSegment(points, point, tolerance = Infinity) {
    let best = null;
    for (let index = 0; index < points.length - 1; index++) {
      const a = points[index],
        b = points[index + 1];
      const lengthSquared = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
      const factor = Math.max(
        0,
        Math.min(1, ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / lengthSquared)
      );
      const projected = {x: a.x + factor * (b.x - a.x), y: a.y + factor * (b.y - a.y)};
      const distance = Math.hypot(point.x - projected.x, point.y - projected.y);
      if (distance <= tolerance && (!best || distance < best.distance)) best = {index, point: projected, distance};
    }
    return best;
  }

  function simplifyOrthogonal(points) {
    const result = [];
    for (const raw of points) {
      const point = clonePoint(raw);
      if (result.length && close(result.at(-1), point)) continue;
      result.push(point);
      while (result.length >= 3) {
        const a = result.at(-3),
          b = result.at(-2),
          c = result.at(-1);
        const collinearX = Math.abs(a.x - b.x) <= EPSILON && Math.abs(b.x - c.x) <= EPSILON;
        const collinearY = Math.abs(a.y - b.y) <= EPSILON && Math.abs(b.y - c.y) <= EPSILON;
        if (!collinearX && !collinearY) break;
        result.splice(result.length - 2, 1);
      }
    }
    return result;
  }

  function anchorRoute(points, from, to) {
    const end = (path, target) => {
      const old = path.pop(),
        previous = path.at(-1);
      if (close(old, target)) {
        path.push(clonePoint(target));
        return path;
      }
      // Keep the final approach direction: an offset must not create a short
      // overlapping tail along the main pipe at the connection.
      path.push(...orthogonalPath(previous, target, Math.abs(previous.y - old.y) <= EPSILON ? 'y' : 'x'));
      if (path.length === 1) path.push(clonePoint(target));
      path[path.length - 1] = clonePoint(target);
      return path;
    };
    return end(end(points.map(clonePoint), to).reverse(), from).reverse();
  }

  function geometryIssues(network) {
    const nodes = new Map(network.nodes.map(node => [node.id, node]));
    return network.edges.flatMap(edge => {
      const from = nodes.get(edge.from),
        to = nodes.get(edge.to),
        p = edge.points;
      if (!from || !to || !p?.length) return [];
      const deviation = Math.max(
        Math.hypot(p[0].x - from.x, p[0].y - from.y),
        Math.hypot(p.at(-1).x - to.x, p.at(-1).y - to.y)
      );
      return deviation > 1e-5
        ? [
            {
              edgeId: edge.id,
              deviation,
              message: `Leitung ${from.name || from.id} ↔ ${to.name || to.id}: Rohrende weicht ${deviation.toFixed(3)} Planpunkte vom Anschluss ab.`
            }
          ]
        : [];
    });
  }

  function repairAnchors(network, tolerance = 2) {
    const repaired = [];
    for (const issue of geometryIssues(network)) {
      const edge = network.edges.find(e => e.id === issue.edgeId);
      if (issue.deviation > tolerance || edge.points.length < 2 || !isOrthogonal(edge.points)) continue;
      edge.points = anchorRoute(
        edge.points,
        network.nodes.find(n => n.id === edge.from),
        network.nodes.find(n => n.id === edge.to)
      );
      repaired.push(edge.id);
    }
    return repaired;
  }

  // Run on a transaction copy. Only explicit node/edge attachments connect.
  function connectTopology(network, uid, {attachments = []} = {}) {
    const nodes = network.nodes,
      originals = network.edges;
    const pointOf = id => nodes.find(n => n.id === id);
    const pathOf = e => e.points || [pointOf(e.from), pointOf(e.to)];
    const junctionAt = point => {
      const node = {
        id: uid('junction'),
        type: 'junction',
        name: nextName(nodes, 'junction'),
        ...clonePoint(point)
      };
      nodes.push(node);
      return node;
    };

    // A placement at an existing pipe end reuses that explicit connection.
    for (const attachment of attachments) {
      const node = pointOf(attachment.nodeId),
        edge = originals.find(e => e.id === attachment.edgeId);
      if (!node || !edge || node.type === 'endpoint') continue;
      const old = [pointOf(edge.from), pointOf(edge.to)].find(
        n => n.id !== node.id && n.type === 'junction' && close(n, node)
      );
      if (!old) continue;
      for (const pipe of originals) {
        if (pipe.from === old.id) pipe.from = node.id;
        if (pipe.to === old.id) pipe.to = node.id;
      }
      nodes.splice(nodes.indexOf(old), 1);
    }
    // Collinear overlap is ambiguous, unlike a perpendicular crossing.
    const bounds = originals.map(edge => {
      const path = pathOf(edge);
      return {
        minX: Math.min(...path.map(p => p.x)),
        maxX: Math.max(...path.map(p => p.x)),
        minY: Math.min(...path.map(p => p.y)),
        maxY: Math.max(...path.map(p => p.y))
      };
    });
    for (let i = 0; i < originals.length; i++)
      for (let j = i + 1; j < originals.length; j++) {
        const aBox = bounds[i],
          bBox = bounds[j];
        if (
          aBox.maxX < bBox.minX - EPSILON ||
          bBox.maxX < aBox.minX - EPSILON ||
          aBox.maxY < bBox.minY - EPSILON ||
          bBox.maxY < aBox.minY - EPSILON
        )
          continue;
        const a = pathOf(originals[i]),
          b = pathOf(originals[j]);
        for (let x = 1; x < a.length; x++)
          for (let y = 1; y < b.length; y++) {
            const p = a[x - 1],
              q = a[x],
              r = b[y - 1],
              t = b[y];
            for (const [axis, fixed] of [
              ['x', 'y'],
              ['y', 'x']
            ]) {
              if (
                Math.abs(p[fixed] - q[fixed]) > EPSILON ||
                Math.abs(r[fixed] - t[fixed]) > EPSILON ||
                Math.abs(p[fixed] - r[fixed]) > EPSILON
              )
                continue;
              if (
                Math.min(Math.max(p[axis], q[axis]), Math.max(r[axis], t[axis])) -
                  Math.max(Math.min(p[axis], q[axis]), Math.min(r[axis], t[axis])) >
                EPSILON
              )
                throw Error('Überlappende oder doppelte Rohrstrecken: bitte die vorhandene Leitung verwenden.');
            }
          }
      }
    const links = [];
    for (const terminal of [...nodes].filter(n => n.type === 'endpoint')) {
      const incident = originals.filter(e => e.from === terminal.id || e.to === terminal.id);
      const interior = attachments.some(
        a =>
          a.nodeId === terminal.id &&
          originals.some(e => e.id === a.edgeId && e.from !== terminal.id && e.to !== terminal.id)
      );
      const attachedEdges = originals.filter(
        e => incident.includes(e) || attachments.some(a => a.nodeId === terminal.id && a.edgeId === e.id)
      );
      const existing = nodes.find(
        n => n.type !== 'endpoint' && close(n, terminal) && attachedEdges.some(e => e.from === n.id || e.to === n.id)
      );
      if (incident.length > 1 || interior || existing) {
        const junction = existing || junctionAt(terminal);
        attachments = attachments.map(a => (a.nodeId === terminal.id ? {...a, nodeId: junction.id} : a));
        for (const edge of incident) {
          if (edge.from === terminal.id) edge.from = junction.id;
          if (edge.to === terminal.id) edge.to = junction.id;
        }
        // Retain an existing terminal link and its hydraulic properties.
        const previous = incident.find(e => e.from === e.to);
        links.push({
          ...previous,
          id: previous?.id || uid('edge'),
          from: junction.id,
          to: terminal.id,
          points: [clonePoint(junction), clonePoint(terminal)]
        });
      }
    }
    const result = [];
    for (const edge of originals) {
      if (edge.from === edge.to) continue;
      const path = pathOf(edge),
        lengths = [0];
      for (let i = 1; i < path.length; i++)
        lengths.push(lengths.at(-1) + Math.abs(path[i].x - path[i - 1].x) + Math.abs(path[i].y - path[i - 1].y));
      const total = lengths.at(-1),
        cuts = [{node: pointOf(edge.from), at: 0}];
      for (const node of nodes) {
        if (
          node.type === 'endpoint' ||
          node.id === edge.from ||
          node.id === edge.to ||
          !attachments.some(a => a.nodeId === node.id && a.edgeId === edge.id)
        )
          continue;
        for (let i = 1; i < path.length; i++)
          if (pointOnSegment(node, path[i - 1], path[i])) {
            const at = lengths[i - 1] + Math.abs(node.x - path[i - 1].x) + Math.abs(node.y - path[i - 1].y);
            if (at > EPSILON && at < total - EPSILON) cuts.push({node, at});
            break;
          }
      }
      cuts.push({node: pointOf(edge.to), at: total});
      cuts.sort((a, b) => a.at - b.at);
      for (let i = 1; i < cuts.length; i++) {
        const a = cuts[i - 1],
          b = cuts[i];
        if (a.node.id === b.node.id) continue;
        if (
          result.some(e => (e.from === a.node.id && e.to === b.node.id) || (e.from === b.node.id && e.to === a.node.id))
        )
          throw Error('Überlappende oder doppelte Rohrstrecken: bitte die vorhandene Leitung verwenden.');
        const points = [
          clonePoint(a.node),
          ...path.filter((p, k) => lengths[k] > a.at + EPSILON && lengths[k] < b.at - EPSILON).map(clonePoint),
          clonePoint(b.node)
        ];
        const fraction = total ? (b.at - a.at) / total : 1,
          copy = JSON.parse(JSON.stringify(edge));
        Object.assign(copy, {id: i === 1 ? edge.id : uid('edge'), from: a.node.id, to: b.node.id, points});
        for (const key of ['extraLengthM', 'pipeRiserLengthM', 'riserLengthM', 'zeta'])
          if (copy[key] !== undefined) copy[key] = Number(copy[key]) * fraction;
        for (const state of Object.values(copy.thermal || {}))
          if (state.deltaZ !== undefined) state.deltaZ = Number(state.deltaZ) * fraction;
        result.push(copy);
      }
    }
    network.edges = [...result, ...links];
    return network;
  }

  function moveNode(network, nodeId, dx, dy) {
    const nodes = (network.nodes || []).map(node => ({...node}));
    const node = nodes.find(item => item.id === nodeId);
    if (!node)
      return {nodes, edges: (network.edges || []).map(edge => ({...edge, points: edge.points?.map(clonePoint)}))};
    node.x += Number(dx);
    node.y += Number(dy);
    const byId = new Map(nodes.map(item => [item.id, item]));
    const edges = (network.edges || []).map(edge => {
      const copy = {...edge, points: edge.points?.map(clonePoint)};
      if (edge.from !== nodeId && edge.to !== nodeId) return copy;
      const from = byId.get(edge.from),
        to = byId.get(edge.to),
        old = edge.points || [from, to];
      const points = old.map(clonePoint);
      if (points.length < 3) {
        const horizontal = Math.abs(old[0].y - old.at(-1).y) <= EPSILON;
        copy.points = simplifyOrthogonal([
          clonePoint(from),
          horizontal ? {x: to.x, y: from.y} : {x: from.x, y: to.y},
          clonePoint(to)
        ]);
      } else {
        if (edge.from === nodeId) {
          const horizontal = Math.abs(old[0].y - old[1].y) <= EPSILON;
          points[0] = clonePoint(from);
          if (horizontal) points[1].y = from.y;
          else points[1].x = from.x;
        }
        if (edge.to === nodeId) {
          const last = points.length - 1,
            horizontal = Math.abs(old[last].y - old[last - 1].y) <= EPSILON;
          points[last] = clonePoint(to);
          if (horizontal) points[last - 1].y = to.y;
          else points[last - 1].x = to.x;
        }
        copy.points = simplifyOrthogonal(points);
      }
      return copy;
    });
    return {nodes, edges};
  }

  function moveNodes(network, nodeIds, dx, dy) {
    const selected = new Set(nodeIds);
    const nodes = (network.nodes || []).map(node =>
      selected.has(node.id) ? {...node, x: node.x + Number(dx), y: node.y + Number(dy)} : {...node}
    );
    const edges = (network.edges || []).map(edge => {
      if (selected.has(edge.from) && selected.has(edge.to))
        return {...edge, points: edge.points?.map(p => ({x: p.x + Number(dx), y: p.y + Number(dy)}))};
      const moved = selected.has(edge.from) ? edge.from : selected.has(edge.to) ? edge.to : null;
      return moved
        ? moveNode({nodes: network.nodes, edges: [edge]}, moved, dx, dy).edges[0]
        : {...edge, points: edge.points?.map(clonePoint)};
    });
    return {nodes, edges};
  }

  function moveEdgeCorner(network, edgeId, index, dx, dy) {
    const nodes = (network.nodes || []).map(node => ({...node}));
    const edges = (network.edges || []).map(edge => {
      const copy = {...edge, points: edge.points?.map(clonePoint)};
      if (edge.id !== edgeId || !copy.points || index < 1 || index >= copy.points.length - 1) return copy;
      const prev = copy.points[index - 1],
        old = copy.points[index],
        next = copy.points[index + 1];
      const corner = {x: old.x + Number(dx), y: old.y + Number(dy)};
      const approach = Math.abs(prev.y - old.y) <= EPSILON ? {x: corner.x, y: prev.y} : {x: prev.x, y: corner.y};
      const departure = Math.abs(next.y - old.y) <= EPSILON ? {x: corner.x, y: next.y} : {x: next.x, y: corner.y};
      copy.points = simplifyOrthogonal([
        ...copy.points.slice(0, index),
        approach,
        corner,
        departure,
        ...copy.points.slice(index + 1)
      ]);
      return copy;
    });
    return {nodes, edges};
  }

  function moveEdgeSegment(network, edgeId, segmentIndex, dx, dy) {
    const nodes = (network.nodes || []).map(node => ({...node}));
    const edges = (network.edges || []).map(edge => {
      const copy = {...edge, points: edge.points?.map(clonePoint)};
      if (edge.id !== edgeId || !copy.points?.[segmentIndex + 1]) return copy;
      const a = copy.points[segmentIndex],
        b = copy.points[segmentIndex + 1];
      const vertical = Math.abs(a.x - b.x) <= EPSILON;
      const movedA = vertical ? {x: a.x + Number(dx), y: a.y} : {x: a.x, y: a.y + Number(dy)};
      const movedB = vertical ? {x: b.x + Number(dx), y: b.y} : {x: b.x, y: b.y + Number(dy)};
      copy.points.splice(segmentIndex, 2, clonePoint(a), movedA, movedB, clonePoint(b));
      copy.points = simplifyOrthogonal(copy.points);
      return copy;
    });
    return {nodes, edges};
  }

  function deleteSelection(network, selection) {
    const nodes = (network.nodes || []).map(node => ({...node}));
    let edges = (network.edges || []).map(edge => ({...edge, points: edge.points?.map(clonePoint)}));
    if (!selection) return {nodes, edges};
    let remainingNodes = nodes;
    const affected = new Set();
    if (selection.kind === 'edge') {
      const removed = edges.find(edge => edge.id === selection.id);
      if (removed) {
        affected.add(removed.from);
        affected.add(removed.to);
      }
      edges = edges.filter(edge => edge.id !== selection.id);
    } else {
      for (const edge of edges.filter(edge => edge.from === selection.id || edge.to === selection.id)) {
        affected.add(edge.from);
        affected.add(edge.to);
      }
      remainingNodes = nodes.filter(node => node.id !== selection.id);
      edges = edges.filter(edge => edge.from !== selection.id && edge.to !== selection.id);
    }
    // A T-piece only exists while three pipes meet there. Join the two remaining
    // pipe sections so deleting a branch does not leave a false junction behind.
    let changed = true;
    while (changed) {
      changed = false;
      for (const node of remainingNodes.filter(item => item.type === 'junction' && affected.has(item.id))) {
        const incident = edges.filter(edge => edge.from === node.id || edge.to === node.id);
        if (incident.length >= 3) continue;
        if (incident.length === 2) {
          const [first, second] = incident;
          // A single merged edge cannot represent two risers with different sizes.
          // Keep the degree-two junction and both hydraulic sections intact.
          if (
            (first.pipeRiser && Number(first.pipeRiserLengthM) > 0) ||
            (second.pipeRiser && Number(second.pipeRiserLengthM) > 0)
          )
            continue;
          const otherA = first.from === node.id ? first.to : first.from;
          const otherB = second.from === node.id ? second.to : second.from;
          const point = id => remainingNodes.find(item => item.id === id);
          const oriented = (edge, from) => {
            const points = edge.points || [point(edge.from), point(edge.to)];
            return (edge.from === from ? points : [...points].reverse()).map(clonePoint);
          };
          const thermal = Object.fromEntries(
            ['suction', 'liquid'].map(type => {
              const a = first.thermal?.[type] || {},
                b = second.thermal?.[type] || {};
              return [
                type,
                {
                  ...a,
                  mode: a.mode === b.mode && a.sizeId === b.sizeId ? a.mode || 'auto' : 'auto',
                  sizeId: a.sizeId === b.sizeId ? a.sizeId : null,
                  deltaZ: (Number(a.deltaZ) || 0) + (Number(b.deltaZ) || 0)
                }
              ];
            })
          );
          const merged = {
            ...first,
            from: otherA,
            to: otherB,
            points: simplifyOrthogonal([...oriented(first, otherA), ...oriented(second, node.id).slice(1)]),
            extraLengthM: (Number(first.extraLengthM) || 0) + (Number(second.extraLengthM) || 0),
            zeta: (Number(first.zeta) || 0) + (Number(second.zeta) || 0),
            thermal
          };
          affected.add(otherA);
          affected.add(otherB);
          edges = edges.filter(edge => edge !== first && edge !== second);
          if (otherA !== otherB) edges.push(merged);
        } else if (incident.length === 0) {
          // Remove an orphaned tee, but retain an unfinished pipe end.
        } else continue;
        remainingNodes = remainingNodes.filter(item => item.id !== node.id);
        changed = true;
        break;
      }
    }
    return {nodes: remainingNodes, edges};
  }

  // Eine Steigleitung ist einer Strecke zugeordnet, nicht einem bestimmten Planpunkt.
  // Die Markierung sitzt daher auf dieser Strecke, möglichst frei von Knoten, anderen Leitungen
  // und Markierungen, und behauptet keine exakte Einbauposition.
  function riserMarkers({nodes, edges}, edgePoints) {
    const markers = [],
      risers = edges.filter(edge => edge.pipeRiser);
    if (!risers.length) return markers;
    const segments = edges.flatMap(edge => {
      const points = edgePoints(edge);
      return points.slice(1).map((b, index) => ({edgeId: edge.id, a: points[index], b}));
    });
    for (const edge of risers) {
      let best = null;
      for (const {edgeId, a, b} of segments) {
        if (edgeId !== edge.id) continue;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        for (const fraction of [0.5, 0.25, 0.75]) {
          const p = {x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction};
          let clearance = length * Math.min(fraction, 1 - fraction);
          for (const other of [...nodes, ...markers])
            clearance = Math.min(clearance, Math.hypot(p.x - other.x, p.y - other.y));
          for (const other of segments) {
            if (other.edgeId === edge.id) continue;
            const dx = other.b.x - other.a.x,
              dy = other.b.y - other.a.y,
              along = Math.max(
                0,
                Math.min(1, ((p.x - other.a.x) * dx + (p.y - other.a.y) * dy) / (dx * dx + dy * dy || 1))
              );
            clearance = Math.min(clearance, Math.hypot(p.x - other.a.x - along * dx, p.y - other.a.y - along * dy));
          }
          if (!best || clearance > best.clearance) best = {p, clearance};
        }
      }
      if (best) markers.push({edgeId: edge.id, ...best.p, ...(edge.pipeRiserDouble ? {double: true} : {})});
    }
    return markers;
  }

  return Object.freeze({
    EPSILON,
    riserMarkers,
    anchorRoute,
    geometryIssues,
    repairAnchors,
    connectTopology,
    moveNodes,
    moveEdgeCorner,
    close,
    parseDecimal,
    orthogonalPath,
    chooseAxis,
    commitCorner,
    finishOrthogonal,
    finishPipeRoute,
    selfConflict,
    dedupe,
    isOrthogonal,
    pointOnSegment,
    segmentIntersection,
    nearestSegment,
    nextName,
    simplifyOrthogonal,
    moveNode,
    moveEdgeSegment,
    deleteSelection
  });
});
