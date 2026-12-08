// three.js ships no types and the Studio installs none: the model viewer (src/preview/model.ts) and its test are the one
// typed code that imports it (a film bundles it untyped), so its modules are untyped here and each types what it reads.
declare module 'three';
declare module 'three/examples/jsm/*';
