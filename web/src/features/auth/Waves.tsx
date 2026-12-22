type Point = readonly [x: number, y: number]

const PERIOD = 1000
const DEPTH = 400

/** Cada ponto é um topo ou um vale. A curva dá duas voltas e termina onde começou, então desliza sem emenda. */
function curve(points: readonly Point[]) {
  const loop = [...points, ...points, points[0]!].map(([x, y], i): Point => [x + PERIOD * Math.floor(i / points.length), y])
  return loop.slice(1).reduce((d, [x, y], i) => {
    const [fromX, fromY] = loop[i]!
    const half = (fromX + x) / 2
    return `${d}C${half},${fromY} ${half},${y} ${x},${y}`
  }, `M0,${points[0]![1]}`)
}

/** Do fundo para a frente. */
const waves = ([
  [[0, 78], [260, 12], [560, 104], [800, 34]],
  [[0, 20], [340, 112], [620, 34], [820, 80]],
  [[0, 26], [460, 118]],
  [[0, 100], [380, 14], [700, 84], [860, 50]],
] satisfies Point[][]).map((points) => `${curve(points)}V${DEPTH}H0Z`)

/** O rastro do perfume: fios que vão de uma curva até a outra e se cruzam no caminho. */
const THREADS = 18
const from: Point[] = [[0, 190], [320, 30], [690, 210], [860, 120]]
const to: Point[] = [[0, 70], [270, 170], [610, 50], [890, 200]]
const threads = Array.from({ length: THREADS }, (_, i) => {
  const mix = (a: number, b: number) => Math.round(a + ((b - a) * i) / (THREADS - 1))
  return curve(from.map(([x, y], p): Point => [mix(x, to[p]![0]), mix(y, to[p]![1])]))
}).join('')

export function Waves() {
  return (
    <div className="auth-waves" aria-hidden>
      <svg className="auth-wave auth-threads" viewBox={`0 0 ${PERIOD * 2} 240`} preserveAspectRatio="none"><path d={threads} vectorEffect="non-scaling-stroke" /></svg>
      {waves.map((d, i) => <svg key={d} className={`auth-wave auth-wave-${i + 1}`} viewBox={`0 0 ${PERIOD * 2} ${DEPTH}`} preserveAspectRatio="none"><path d={d} /></svg>)}
    </div>
  )
}
