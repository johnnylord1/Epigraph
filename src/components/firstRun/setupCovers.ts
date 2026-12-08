import lantern from "../../assets/first-run-covers/lantern7.jpg";
import kingdom from "../../assets/first-run-covers/castle5.jpg";
import night from "../../assets/first-run-covers/neon12.jpg";
import sword from "../../assets/first-run-covers/blade2.jpg";
import orchard from "../../assets/first-run-covers/orchard4.jpg";
import coral from "../../assets/first-run-covers/reef6.jpg";
import coyote from "../../assets/first-run-covers/desert8.jpg";
import ash from "../../assets/first-run-covers/ash17.jpg";
import salt from "../../assets/first-run-covers/coast22.jpg";
import starling from "../../assets/first-run-covers/street14.jpg";
import tide from "../../assets/first-run-covers/tide91.jpg";
import moth from "../../assets/first-run-covers/moth3.jpg";
import engine from "../../assets/first-run-covers/train33.jpg";
import map from "../../assets/first-run-covers/map29.jpg";
import heron from "../../assets/first-run-covers/heron40.jpg";
import ember from "../../assets/first-run-covers/ember51.jpg";
import veil from "../../assets/first-run-covers/veil61.jpg";
import lamp from "../../assets/first-run-covers/lamp72.jpg";

// Order and tint match the sample covers in the First Run mockups.
export const setupCovers = {
  lantern: { src: lantern, hue: 40 },
  kingdom: { src: kingdom, hue: 300 },
  night: { src: night, hue: 330 },
  sword: { src: sword, hue: 190 },
  orchard: { src: orchard, hue: 140 },
  coral: { src: coral, hue: 175 },
  coyote: { src: coyote, hue: 60 },
  ash: { src: ash, hue: 15 },
  salt: { src: salt, hue: 210 },
  starling: { src: starling, hue: 280 },
  tide: { src: tide, hue: 230 },
  moth: { src: moth, hue: 20 },
  engine: { src: engine, hue: 250 },
  map: { src: map, hue: 265 },
  heron: { src: heron, hue: 200 },
  ember: { src: ember, hue: 25 },
  veil: { src: veil, hue: 50 },
  lamp: { src: lamp, hue: 320 },
} as const;
