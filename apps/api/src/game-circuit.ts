const size = 4;
const directions = [1, 2, 4, 8] as const;

export type CircuitPuzzle = { game: 'circuit-shift'; size: number; source: number; terminals: number[]; tiles: number[] };

function neighbors(tile: number, width: number) {
  const x = tile % width;
  const y = Math.floor(tile / width);
  return [y > 0 ? tile - width : -1, x < width - 1 ? tile + 1 : -1,
    y < width - 1 ? tile + width : -1, x > 0 ? tile - 1 : -1];
}

export function rotateTile(mask: number) {
  return ((mask << 1) & 15) | (mask >> 3);
}

export function circuitPower(puzzle: CircuitPuzzle, tiles: number[]) {
  const powered = [puzzle.source];
  const visited = new Set(powered);
  let leaks = false;
  for (let head = 0; head < powered.length; head++) {
    const tile = powered[head];
    neighbors(tile, puzzle.size).forEach((next, direction) => {
      if (!(tiles[tile] & directions[direction])) return;
      if (next < 0 || !(tiles[next] & directions[(direction + 2) % 4])) {
        leaks = true;
      } else if (!visited.has(next)) {
        visited.add(next);
        powered.push(next);
      }
    });
  }
  return { powered, won: powered.length === tiles.length && !leaks };
}

function connect(grid: number[], from: number, to: number, dir: number) {
  grid[from] |= directions[dir];
  grid[to] |= directions[(dir + 2) % 4];
}

export function makeCircuit(draw: (max: number) => number): CircuitPuzzle {
  const source = [0, size - 1, size * (size - 1), size * size - 1][draw(4)];
  let grid: number[] = [];
  let leaves: number[] = [];
  for (let attempt = 0; attempt < 12 && leaves.length < 3; attempt++) {
    grid = Array<number>(size * size).fill(0);
    const visited = new Set([source]);
    while (visited.size < grid.length) {
      const edges = [...visited].flatMap((from) => neighbors(from, size).flatMap((to, direction) =>
        to >= 0 && !visited.has(to) ? [{ from, to, direction }] : []));
      const { from, to, direction } = edges[draw(edges.length)];
      connect(grid, from, to, direction);
      visited.add(to);
    }
    leaves = grid.flatMap((mask, index) => index !== source && directions.some((bit) => bit === mask) ? [index] : []);
  }
  if (leaves.length < 3) {
    grid = Array<number>(size * size).fill(0);
    for (let row = 0; row < size; row++) {
      const start = row * size;
      if (row) connect(grid, start - size, start, 2);
      for (let col = 1; col < size; col++) connect(grid, start + col - 1, start + col, 1);
    }
    leaves = grid.flatMap((mask, index) => index !== source && directions.some((bit) => bit === mask) ? [index] : []);
  }
  const terminals = Array.from({ length: 3 }, () => leaves.splice(draw(leaves.length), 1)[0]);
  const tiles = grid.map((mask, index) => {
    if (index === source || terminals.includes(index)) return mask;
    const turns = draw(4);
    for (let turn = 0; turn < turns; turn++) mask = rotateTile(mask);
    return mask;
  });
  const puzzle = { game: 'circuit-shift' as const, size, source, terminals, tiles };
  if (circuitPower(puzzle, tiles).won) {
    const index = grid.findIndex((mask, i) => i !== source && !terminals.includes(i) && rotateTile(mask) !== mask);
    tiles[index] = rotateTile(tiles[index]);
  }
  return puzzle;
}
