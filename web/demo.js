export const DEMO_INTERVAL = 6500;
export const EXAMPLES = [
  {
    image: '/demo/local-sea.webp',
    hu: 'Egy apró sárga vitorlás ring az éjszakai tengeren, felette a hold.',
    en: 'A tiny yellow sailboat rocks on the night sea beneath the moon.',
    speed: .8, force: .28, color: .28, pulse: .24,
  },
  {
    image: '/demo/local-rocket.webp',
    hu: 'Egy vörös rakéta száguld a lila hegyek fölé. A láng bevilágítja az eget.',
    en: 'A red rocket shoots above purple mountains, lighting the sky with its flame.',
    speed: 2.8, force: .81, color: .58, pulse: .66,
  },
  {
    image: '/demo/local-forest.webp',
    hu: 'Egy vörös róka áll a ködös tisztáson. A fák között áttör a reggeli aranyfény.',
    en: 'A red fox stands in a misty clearing as golden morning light breaks through the trees.',
    speed: 1.2, force: .42, color: .25, pulse: .34,
  },
  {
    image: '/demo/local-city.webp',
    hu: 'Egy borostyánszínű esernyő halad át az esős belvároson. A neonfény visszatükröződik az úton.',
    en: 'An amber umbrella crosses a rainy downtown street. Neon light reflects off the pavement.',
    speed: 1.9, force: .54, color: .73, pulse: .54,
  },
  {
    image: '/demo/local-snow.webp',
    hu: 'Havas völgyben egy hegyi ház ablaka világít. Fölötte lassan hullámzik a sarki fény.',
    en: 'A cabin window glows in a snowy valley while the aurora slowly ripples overhead.',
    speed: .64, force: .21, color: .35, pulse: .18,
  },
];

export function exampleIndex(elapsed) {
  return Math.floor(Math.max(0, elapsed) / DEMO_INTERVAL) % EXAMPLES.length;
}

export function demoVoice(example, elapsed) {
  const phase = elapsed / 1000 * example.speed;
  const syllable = Math.pow(Math.max(0, Math.sin(phase * 5.2)), 3);
  const pause = Math.min(1, (Math.sin(phase * .9) + 1) * 1.1);
  return {
    energy: example.force * pause * (.42 + .58 * syllable),
    treble: example.color * (.5 + .5 * syllable),
    attack: example.pulse * syllable,
  };
}
