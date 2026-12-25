# The studio

A place apart from the board where units and profile pictures are shown large: on the Collection page, in crates, and on small pictures of units in menus and in the console. Code: `src/render/three/studio/`. Every number is in `style.ts` there.

It borrows the models, the light and the canvas of the game. So a unit in the studio looks exactly like in a match, nothing is loaded twice, and it costs nothing while nobody uses it.

```ts
const { studio } = game.view; // undefined without 3D

// a picture: the canvas comes back at once and is filled within the next frames, or once the armor of a special skin is here
studio.picture('brute', 'frost', '#2f8fe0', 200, 220);

// an act fills the window until the returned function is called; the match behind it is not drawn meanwhile
const stop = studio.play((dt) => ({ figures: [{ unit: 'brute', finish: 'frost', x: 0, z: 0, yaw: Math.PI / 2 }], color: '#2f8fe0', at: [0, 1, 0], size: 3, frame }));
```

- An act returns a `Shot` for every frame: who stands where, profile pictures (`plaques`), tiles, the crate, dust, and where the camera looks. `frame` is the part of the window it has to fit into; HTML goes on top.
- For HTML, `skinPicture()` in `src/collection/look.ts` is easier. It keeps pictures it has taken, and has an answer for browsers without 3D. `soldierPicture()` is the one for the console, where a picture has the crop and the brighter light of the rendered portraits it stands next to (`console` and `portrait` in `style.ts`).
- An act also gets `isHere(skin)`: whether the armor of a [special skin](skins.md#special-skins) has been downloaded. Asking starts the download, and until then the unit wears the standard look, so an act should wait with showing it off.
- `Turntable` (the Collection page) and `CrateShow` (opening a crate) are the two acts so far. Both only compute shots, so tests can run them without a browser.

## Look

1. The same lines as the arena: a dark tile with a thin inlaid frame, and one line in the player's color.
2. A soft light on the wall behind, because dark armor disappears in front of black.
3. A long lens from slightly above, so a rifle that points at the camera does not look huge. Head and shoulders are seen from the height of the eyes instead, because from above a helmet hides the face.
4. The crate is steel like a bunker. Color only on its sign and thin bands.
5. A profile picture is a plaque: a thick octagon of the same steel that hangs over its tile, with the sign of the crates on its back (`plaque.ts`). The picture keeps its own light and colors, and the lamps of the studio only shine on the glass over it, so it looks the same as in the corner of a menu. It turns around to become another picture. A background is a wide plaque of the same make (`STUDIO.wide`).

## Cost

Pictures are drawn into a corner of the canvas right before the frame that covers it, at most 6 ms of them per frame. The Collection page takes 5 draw calls, or 6 with a picture, and a crate with three soldiers 13, against about 40 for a match. Not measured on a real graphics card.
