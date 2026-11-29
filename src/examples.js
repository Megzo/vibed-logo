// The example gallery: ready-made drawings a child can run and change. Each example has an
// `id`, a `title` and a `program` in both languages (`{ en, hu }`), each program written
// with that language's names and comments only. The two programs of an example draw the
// same lines, and every one fits the canvas of a phone (see test/examples.test.js). Pure
// data: app.js shows the gallery and loads a program into the editor.

export const examples = [
  {
    id: 'square',
    title: { en: 'Square', hu: 'Négyzet' },
    program: {
      en: `; A square: four equal sides and four right turns
setpencolor "blue
setpensize 3
repeat 4 [
  forward 100
  right 90
]
`,
      hu: `; Négyzet: négy egyforma oldal és négy derékszögű fordulat
tollszín "kék
tollvastagság 3
ismételd 4 [
  előre 100
  jobbra 90
]
`,
    },
  },
  {
    id: 'star',
    title: { en: 'Star', hu: 'Csillag' },
    program: {
      en: `; A five-pointed star: the turtle turns 144 degrees at each point
setpencolor "orange
setpensize 3
; Go up to the top point without drawing
penup
forward 100
right 162
pendown
repeat 5 [
  forward 200
  right 144
]
`,
      hu: `; Ötágú csillag: a teknőc minden csúcsban 144 fokot fordul
tollszín "narancssárga
tollvastagság 3
; Rajzolás nélkül megy fel a felső csúcsba
tollatfel
előre 100
jobbra 162
tollatle
ismételd 5 [
  előre 200
  jobbra 144
]
`,
    },
  },
  {
    id: 'spiral',
    title: { en: 'Spiral', hu: 'Spirál' },
    program: {
      en: `; A spiral: every side is a little longer than the one before
setpencolor "purple
setpensize 2
repeat 80 [
  forward repcount * 2.5
  right 91
]
`,
      hu: `; Spirál: minden oldal egy kicsit hosszabb az előzőnél
tollszín "lila
tollvastagság 2
ismételd 80 [
  előre ismszám * 2.5
  jobbra 91
]
`,
    },
  },
  {
    id: 'flower',
    title: { en: 'Flower', hu: 'Virág' },
    program: {
      en: `; A flower: twelve petals around the middle, on a green stem
to petal
  ; Two curves make one petal
  repeat 2 [
    repeat 30 [
      forward 2.5
      right 4
    ]
    right 60
  ]
end

; The stem
setpencolor "green
setpensize 4
back 110
forward 110
; The petals
setpencolor "pink
setpensize 2
repeat 12 [
  petal
  right 30
]
`,
      hu: `; Virág: tizenkét szirom a közepe körül, zöld száron
tanuld szirom
  ; Két ív ad ki egy szirmot
  ismételd 2 [
    ismételd 30 [
      előre 2.5
      jobbra 4
    ]
    jobbra 60
  ]
vége

; A szár
tollszín "zöld
tollvastagság 4
hátra 110
előre 110
; A szirmok
tollszín "rózsaszín
tollvastagság 2
ismételd 12 [
  szirom
  jobbra 30
]
`,
    },
  },
  {
    id: 'tree',
    title: { en: 'Fractal tree', hu: 'Fraktálfa' },
    program: {
      en: `; A fractal tree: every branch carries two smaller trees
to tree :size
  ; A branch too small to see ends the tree
  if :size < 8 [stop]
  ; The small branches are the green leaves
  ifelse :size < 16 [setpencolor "green] [setpencolor "brown]
  setpensize :size / 8
  forward :size
  left 25
  tree :size * 0.7
  right 50
  tree :size * 0.7
  left 25
  ; Back to where the branch started, without drawing
  penup
  back :size
  pendown
end

penup
back 110
pendown
tree 70
`,
      hu: `; Fraktálfa: minden ágon két kisebb fa nő
tanuld fa :méret
  ; A túl kicsi ágnál véget ér a fa
  ha :méret < 8 [állj]
  ; A kis ágak a zöld levelek
  hakülönben :méret < 16 [tollszín "zöld] [tollszín "barna]
  tollvastagság :méret / 8
  előre :méret
  balra 25
  fa :méret * 0.7
  jobbra 50
  fa :méret * 0.7
  balra 25
  ; Vissza az ág elejére, rajzolás nélkül
  tollatfel
  hátra :méret
  tollatle
vége

tollatfel
hátra 110
tollatle
fa 70
`,
    },
  },
  {
    id: 'snowflake',
    title: { en: 'Snowflake', hu: 'Hópehely' },
    program: {
      en: `; A snowflake: each side of a triangle gets a bump, and each bump smaller bumps
to side :length :depth
  ; At depth 0 the side is a straight line
  if :depth = 0 [forward :length stop]
  side :length / 3 :depth - 1
  left 60
  side :length / 3 :depth - 1
  right 120
  side :length / 3 :depth - 1
  left 60
  side :length / 3 :depth - 1
end

setpencolor "lightblue
setpensize 2
; Go to the bottom left corner without drawing
penup
left 90
forward 90
left 90
forward 52
left 150
pendown
repeat 3 [
  side 180 3
  right 120
]
`,
      hu: `; Hópehely: a háromszög minden oldalán egy púp, minden púpon kisebb púpok
tanuld oldal :hossz :mélység
  ; 0 mélységben az oldal egy egyenes vonal
  ha :mélység = 0 [előre :hossz állj]
  oldal :hossz / 3 :mélység - 1
  balra 60
  oldal :hossz / 3 :mélység - 1
  jobbra 120
  oldal :hossz / 3 :mélység - 1
  balra 60
  oldal :hossz / 3 :mélység - 1
vége

tollszín "világoskék
tollvastagság 2
; Rajzolás nélkül megy a bal alsó sarokba
tollatfel
balra 90
előre 90
balra 90
előre 52
balra 150
tollatle
ismételd 3 [
  oldal 180 3
  jobbra 120
]
`,
    },
  },
];
