# Drawing: how to draw, layout, data, recipes, determinism

## Choosing how to draw

How to draw a layer is your choice. Weigh, in this order: what the person asked for (a look, a reference, a
technique they named); the motion the film draws in, whose components and `MOTION.md` already decide much of it;
what the picture needs; and what it costs to make and to export. A scene may mix several ways, one a layer.

The table is where to start, not a rule: it says what usually serves each kind of picture. When another way serves
this film better, take it, and explore one the table does not name if it seems better still. The runtime provides
React, `@motionhub/runtime` and three.js; anything else is code you write into the project, or a library you bring
into it whose licence lets the film use it. Whatever you choose keeps the format's own rules: every frame drawn
from `useTime()` alone, at most 16 WebGL contexts, the person's files kept. When you depart from the table, say in
your plan which way you took and why.

| The picture needs | Usually drawn with | Usually not for |
|---|---|---|
| Words, interface, layout, a card that grows into a panel, a 2D camera move | HTML and CSS: flex and grid in a layer, properties from `useTime()` | thousands of moving things |
| Icons, a line that draws itself, charts, diagrams, a formula's figure | SVG | thousands of shapes, texture |
| Thousands of particles, pixel art, a field of repeated shapes, a procedural pattern | a 2D canvas, redrawn whole each frame | words, anything a person will point at |
| Surface: grain, scanlines, a vignette, film, a CRT's curve and fringes | a fragment shader on a full-frame quad (three.js `ShaderMaterial`) | content: it treats what is drawn, it does not draw it |
| Real depth: objects, light, a camera that moves through a space | three.js | flat pictures with a little parallax (move HTML layers at different speeds) |
| A hand-drawn line or fill | SVG or a 2D canvas with a seeded wobble (recipe below) | — |
| A real place, person or event | not drawing: a picture or clip from `use_media`, or the person's own | — |

What each choice costs in the Studio, to weigh against what it gives the picture:

- **Words as pixels go unchecked.** `check` reads the page: text past the frame, faces never loaded, characters a
  face lacks. Words drawn into a canvas or a shader are pixels it cannot read. Words in HTML over the canvas keep
  them checked; when the look needs them drawn as pixels, check them yourself with stills.
- **Pixels are one thing to point at.** In HTML and SVG a person can pick the very element to change; a canvas is one
  element to them, and they can only drag a region over it. Things they are likely to ask about (a label, a figure,
  a product's name) are easier to change when they are elements.
- **WebGL costs time to export.** A machine with no usable GPU draws WebGL on the CPU: a three.js film that exports in
  about 2 minutes on a GPU takes about 25 on the CPU. Worth it where the picture needs depth or surface; costly where
  HTML, SVG or a 2D canvas would have looked the same.
- **A page keeps at most 16 WebGL contexts**: one renderer a layer, or one shared, lost when its layer goes.

## Layout and data

- Lay out inside a layer with CSS flex and grid, not hand-placed coordinates.
- Data drives the picture: bars, ticks and dots are a `.map` over a table, positioned by a scale function; a key comes from the same table.

## A 2D canvas

Size it to its layer in the frame's pixels, and draw the whole frame from `t` every time: clear, then draw. Never
add to what the last frame left: the export draws frames in any order, and several at once.

```tsx
function Field() {
  const t = useTime();
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d')!;
    ctx.clearRect(0, 0, 1600, 900);
    const rand = seededRandom('field'); // made anew each frame: the same sequence every frame
    for (let i = 0; i < 3000; i++) {
      const x0 = rand() * 1600, y0 = rand() * 900, delay = rand() * 0.8;
      const k = interpolate(t, [0.5 + delay, 2 + delay], [0, 1], {easing: Easing.outCubic, clamp: true});
      ctx.fillRect(Math.round(x0 + k * 200), Math.round(y0), 3, 3);
    }
  }, [t]);
  return <canvas ref={ref} width={1600} height={900} style={{width: '100%', height: '100%'}} />;
}
```

- **Particles into words**: write the words on a canvas never shown (`fillText` in a face the film loads), read
  `getImageData` for the pixels that have colour, and give particle `i` the `i`-th such pixel as its end; its start
  comes from `seededRandom` by its index. Showing the words themselves in HTML once the particles settle lets
  `check` read them.
- **Pixel art**: draw on a small canvas (for example 320 × 180) and scale it up by a whole number with
  `image-rendering: pixelated`; round every position. Step a character's pose (`Math.floor(t * 10)`), never the
  camera.

## A shader for surface

A shader treats a picture; it does not draw content. Two ways:

- **Over the picture** (grain, scanlines, a vignette, a light leak): a transparent full-frame layer on top, its
  fragment shader drawing only the effect. The words and pictures below stay HTML.
- **Through the picture** (a CRT's curve, colour fringes, a blur): the content has to be the shader's texture, so draw
  it on a 2D canvas, hand that canvas to three.js as a `CanvasTexture`, and set `needsUpdate` each frame. Words over it in
  HTML stay crisp and checked; words inside it bend with the picture, which a look may want.

Give the shader the time as a uniform from `useTime()`; grain that changes each frame takes the frame's number
(`Math.floor(t * fps)`, `fps` from `useVideoConfig()`) as its seed, never a clock.

## three.js

Create the renderer once with `preserveDrawingBuffer: true`, render once a frame in a `useLayoutEffect` keyed on
`useTime()`, and usually set its words in HTML over the canvas. Place every object, light and the camera from `t`; never
let three.js keep its own clock or loop. A model the person brings (glTF) is imported from the project like an image.

## A hand-drawn line

Draw the stroke as many short segments, each point moved a little by `seededRandom`. A line that is "alive" changes
its seed every few frames (``seededRandom(`stroke-${i}-${Math.floor(t * fps / 4)}`)`` changes it every fourth frame);
a still line keeps one seed. A seed from anything but `t` and the stroke's index makes the line shake at random.

## Recipes (inside a layer, `const t = useTime()`)

- **Count up**: `const n = Math.round(interpolate(t, [0.5, 2], [0, 76], {easing: Easing.outQuart, clamp: true}))`.
- **Stagger a series**: offset each item's window by its index, `interpolate(t, [0.4 + i * 0.12, 0.9 + i * 0.12], [0, 1], {easing: Easing.outCubic, clamp: true})`, or wrap each in `<Sequence from={0.4 + i * 0.12}>`.
- **A stroke that draws itself**: `const draw = interpolate(t, [1, 2.5], [0, 1], {easing: Easing.inOutCubic, clamp: true})`, then `<path strokeDasharray={len} strokeDashoffset={len * (1 - draw)} />`.
- **Typing**: `text.slice(0, Math.round(interpolate(t, [0, 2], [0, text.length], {clamp: true})))`.
- **A slow move on a photo**: `transform: scale(${interpolate(t, [0, 8], [1, 1.08], {easing: Easing.inOutSine})})`.
- **A long film's chapter rail**: a layer in `<Film>`, filled by `useCompositionTime()` against the scenes' spans.

## Formulas

Variables in italic; `<sup>` and `<sub>` for powers and indices; a fraction is a column over a rule. Each term is its own element, lit on the line that names it. The lines say what a term means; they do not read the formula out.

## Determinism

Beyond film-format.md (time from `useTime()` only, `seededRandom`, no clocks or CSS animations):
- Round computed positions to whole pixels (`Math.round`) for crisp edges.
- Draw an arrow as one filled shape, not a line and a head.
- Use only the font weights the face has.
- Drive three.js from `useTime()`, never from its own clock or loop.
- Keep a growing shape's scale off exactly 0 when it must be seen.
