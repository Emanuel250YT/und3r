/**
 * What a ghost uploads for a tournament: a real work that fits the category and,
 * when it can, the theme (`@/demo/library`), or a generated one when the library
 * has none left or a download fails (ink drawings, flat digital art, paintings,
 * renders, photos, clips); with a title and hashtags in the app's language.
 */
import {
  gradedPhoto,
  objectsSvg,
  paintingSvg,
  pick,
  png,
  seeded,
  type Grade,
  type Hand,
  type Rng,
  type SceneName,
} from '@/demo/art';
import { libraryClip, libraryImage, libraryItem } from '@/demo/library';
import { clip } from '@/demo/video';

export interface Work {
  file: Buffer;
  filename: string;
  mime: string;
  title: string;
  tags: string[];
}

const THEME_SCENES: [RegExp, SceneName[]][] = [
  [/ciudad|noche/i, ['city']],
  [/retrato|rostro|alguien/i, ['portrait', 'portrait', 'faceless']],
  [/amor|coraz/i, ['depth', 'depth', 'portrait']],
  [/criatura|monstr/i, ['creature']],
  [/futuro/i, ['future']],
  [/viento/i, ['wind']],
  [/lugar favorito|ra[ií]ces|lluvia/i, ['landscape', 'sea', 'landscape']],
];
const WILDCARDS: SceneName[] = ['landscape', 'sea', 'abstract', 'creature', 'portrait', 'wind'];

const HANDS: Record<string, Hand[]> = {
  drawing: ['ink', 'ink', 'inkwash'],
  'digital-art': ['flat', 'outline'],
  painting: ['paint', 'paint', 'paint', 'inkwash'],
};

type Kind = SceneName | 'objects' | 'photo' | 'dance' | 'music' | 'bounce';

const TITLES: Record<Kind, string[]> = {
  city: [
    'Ciudad de noche',
    'Luces que no duermen',
    'La avenida a las 3 a. m.',
    'Ventanas encendidas',
    'Último colectivo',
    'Neón y lluvia',
    'Insomnio urbano',
    'Azoteas',
    'Desde mi balcón',
    'La ciudad respira',
    'Faroles',
    'Turno noche',
  ],
  landscape: [
    'Mi lugar favorito',
    'La casa del cerro',
    'Domingo en el campo',
    'Donde crecí',
    'Verano eterno',
    'Camino a casa',
    'Colinas',
    'El árbol del patio',
    'Tarde lenta',
    'Raíces',
  ],
  sea: [
    'Marea alta',
    'El faro',
    'Agua salada',
    'Horizonte',
    'Postal de verano',
    'Ola número siete',
    'Mar adentro',
    'Puerto viejo',
  ],
  portrait: [
    'Retrato de mi abuela',
    'Alguien que quiero',
    'Ella, en abril',
    'Mi hermano a los 10',
    'Autorretrato con flores',
    'La vecina del quinto',
    'Mamá leyendo',
    'Mirada',
    'Persona favorita',
    'Mi mejor amiga',
  ],
  faceless: ['Sin rostro', 'Un retrato sin rostro', 'Recuerdo borroso', 'Quien fuiste', 'Anónima'],
  creature: [
    'Criatura de bolsillo',
    'El monstruo del placard',
    'Bicho raro',
    'Ojitos',
    'Guardián del jardín',
    'Mascota imposible',
    'Glup',
    'El que vive bajo la cama',
    'Tentáculo amable',
  ],
  future: [
    'El futuro que imagino',
    'Año 2099',
    'Ciudad flotante',
    'Sol sintético',
    'Colonia en Marte',
    'Neón infinito',
    'Mañana',
    'Órbita baja',
    'Retrofuturo',
  ],
  depth: [
    'La profundidad del amor',
    'Corazón abisal',
    'Hundirse lento',
    'Lo que guardo',
    'Debajo del agua',
    'Latido azul',
    'Amor de fondo',
    'Burbuja',
  ],
  wind: [
    'Lo que el viento se llevó',
    'Ráfaga',
    'Volar',
    'Hojas de otoño',
    'Barrilete',
    'Se fue volando',
    'Soplo',
    'Remolino',
  ],
  abstract: [
    'Ritmo',
    'Formas que se abrazan',
    'Composición n.º 7',
    'Equilibrio',
    'Ruido blanco',
    'Geometría del domingo',
    'Pausa',
    'Eco',
  ],
  objects: [
    'Objetos imposibles',
    'Equilibrio precario',
    'Bodegón digital',
    'Gravedad cero',
    'Esferas',
    'Juguetes de vidrio',
    'Render de las 4 a. m.',
    'Plástico brillante',
    'Naturaleza muerta 3D',
  ],
  photo: [
    'Luces de la avenida',
    'Esquina',
    'Reflejo',
    'Hora azul',
    'Calle mojada',
    'Desde el tren',
    'Afuera',
    'Grano fino',
    'Lo cotidiano',
    'Contraluz',
    'Ventana',
    'Sin título (rollo 12)',
  ],
  dance: [
    'Un solo paso',
    'Bailo en mi cuarto',
    'Coreo del patio',
    'Ritmo propio',
    'Ensayo general',
    'Freestyle',
    'Pasos de domingo',
    'Mi lugar favorito',
  ],
  music: [
    'Tu canción favorita',
    'Lado B',
    'Demo en casa',
    'Vinilo',
    'Estribillo',
    'Bajo y batería',
    'Sesión en vivo',
    'Single',
  ],
  bounce: [
    'Un loop perfecto',
    'Rebote',
    'Pelotita',
    'Ciclo',
    'Squash & stretch',
    'Fotograma 24',
    'Salto',
    'Vuelta y vuelta',
  ],
};

const CATEGORY_TAGS: Record<string, string[]> = {
  drawing: ['dibujo', 'tinta', 'sketch', 'lineart', 'birome', 'ilustracion'],
  'digital-art': ['arte', 'digital', 'ilustracion', 'color', 'procreate', 'neon'],
  painting: ['pintura', 'oleo', 'acuarela', 'color', 'lienzo', 'gouache'],
  photography: ['foto', 'calle', '35mm', 'nocturna', 'analogica', 'urbana'],
  '3d': ['3d', 'render', 'blender', 'isometrico', 'cgi'],
  dance: ['baile', 'coreo', 'danza', 'freestyle', 'ritmo'],
  'music-video': ['videoclip', 'musica', 'vinilo', 'beat'],
  animation: ['animacion', 'loop', '2d', 'frames', 'cartoon'],
};
const KIND_TAGS: Partial<Record<Kind, string[]>> = {
  city: ['ciudad', 'noche'],
  landscape: ['paisaje', 'naturaleza'],
  sea: ['mar', 'verano'],
  portrait: ['retrato', 'familia'],
  faceless: ['retrato', 'misterio'],
  creature: ['criatura', 'monstruo'],
  future: ['futuro', 'synthwave'],
  depth: ['amor', 'oceano'],
  wind: ['viento', 'otoño'],
  abstract: ['abstracto', 'formas'],
};

function tagsFor(r: Rng, category: string, kind: Kind): string[] {
  const pool = [...(CATEGORY_TAGS[category] ?? ['arte']), ...(KIND_TAGS[kind] ?? [])];
  const out = new Set<string>();
  const count = 2 + Math.floor(r() * 3);
  while (out.size < Math.min(count, pool.length)) out.add(pick(r, pool));
  return [...out];
}

function sceneFor(r: Rng, theme: string): SceneName {
  const matched = THEME_SCENES.find(([re]) => re.test(theme))?.[1];
  return matched && r() < 0.85 ? pick(r, matched) : pick(r, WILDCARDS);
}

function gradeFor(r: Rng, theme: string): Grade {
  return /noche|ciudad/i.test(theme)
    ? pick(r, ['night', 'night', 'night', 'mono', 'cool'] as const)
    : pick(r, ['warm', 'mono', 'cool', 'warm'] as const);
}

const VIDEO: Record<string, 'dance' | 'music' | 'bounce'> = {
  dance: 'dance',
  'music-video': 'music',
  animation: 'bounce',
};

/** A work for `category` on `theme`, deterministic per seed. */
export async function makeWork(category: string, theme: string, seed: string): Promise<Work> {
  const r = seeded(`work:${seed}`);
  const video = VIDEO[category];
  const item = libraryItem(r, category, theme);
  if (item) {
    try {
      if (video) {
        return {
          file: await libraryClip(item),
          filename: 'work.mp4',
          mime: 'video/mp4',
          title: pick(r, TITLES[video]),
          tags: tagsFor(r, category, video),
        };
      }
      const kind: Kind =
        category === 'photography' ? 'photo' : category === '3d' ? 'objects' : sceneFor(r, theme);
      return {
        file: await libraryImage(item),
        filename: 'work.jpg',
        mime: 'image/jpeg',
        title: pick(r, TITLES[kind]),
        tags: tagsFor(r, category, kind),
      };
    } catch (err) {
      console.warn(`  library ${item.page}: ${(err as Error).message}; generating a work instead`);
    }
  }
  if (video) {
    return {
      file: await clip(video, seed),
      filename: 'work.mp4',
      mime: 'video/mp4',
      title: pick(r, TITLES[video]),
      tags: tagsFor(r, category, video),
    };
  }
  if (category === 'photography') {
    return {
      file: await gradedPhoto(`und3r-${seed}`, gradeFor(r, theme)),
      filename: 'work.jpg',
      mime: 'image/jpeg',
      title: pick(r, TITLES.photo),
      tags: tagsFor(r, category, 'photo'),
    };
  }
  if (category === '3d') {
    return {
      file: await png(objectsSvg(seed)),
      filename: 'work.png',
      mime: 'image/png',
      title: pick(r, TITLES.objects),
      tags: tagsFor(r, category, 'objects'),
    };
  }
  const scene = sceneFor(r, theme);
  return {
    file: await png(paintingSvg(seed, scene, pick(r, HANDS[category] ?? ['flat', 'outline']))),
    filename: 'work.png',
    mime: 'image/png',
    title: pick(r, TITLES[scene]),
    tags: tagsFor(r, category, scene),
  };
}
