/**
 * The demo ghosts: made-up artists with a handle, a display name, a bio and a
 * main discipline. The first fifty handles are the original demo bots (their
 * keys already live in .data/demo-bots.json), so their order must not change.
 */

export type Skill =
  | 'drawing'
  | 'digital-art'
  | 'painting'
  | 'photography'
  | '3d'
  | 'dance'
  | 'music-video'
  | 'animation';

export interface Ghost {
  handle: string;
  name: string;
  skill: Skill;
}

const g = (handle: string, name: string, skill: Skill): Ghost => ({ handle, name, skill });

export const ROSTER: Ghost[] = [
  g('luna_traza', 'Luna Ferreyra', 'drawing'),
  g('pixelcolibri', 'Valentina Ruiz', 'digital-art'),
  g('tinta_norte', 'Joaquín Paredes', 'drawing'),
  g('marea_azul', 'Marina Azcuénaga', 'photography'),
  g('houdinniart33', 'Houdinni', 'digital-art'),
  g('gris_perla', 'Perla Grisolía', 'painting'),
  g('trazo_vivo', 'Bruno Salvatierra', 'drawing'),
  g('neon_jacaranda', 'Jacarandá', 'digital-art'),
  g('polvo_de_oro', 'Dora Polverini', 'painting'),
  g('nube_lenta', 'Ana Nubiola', 'animation'),
  g('cobalto_kid', 'Kid Cobalto', '3d'),
  g('ana_acuarela', 'Ana Acuña', 'painting'),
  g('zurdo_ink', 'Tomás Ibarra', 'drawing'),
  g('sol_de_papel', 'Sol Benítez', 'drawing'),
  g('menta_fresca', 'Camila Fresco', 'digital-art'),
  g('loop_studio', 'Loop Studio', 'animation'),
  g('faro_rojo', 'Rodrigo Faro', 'photography'),
  g('kiwi_sketch', 'Kiwi', 'drawing'),
  g('origami_rex', 'Rex Okamoto', '3d'),
  g('vela_violeta', 'Violeta Vela', 'painting'),
  g('tiza_y_cafe', 'Tiza y Café', 'drawing'),
  g('mango_beats', 'Mango Beats', 'music-video'),
  g('plumon_fino', 'Pilar Montes', 'drawing'),
  g('rayo_lunar', 'Rayo Lunar', 'dance'),
  g('barro_suave', 'Benjamín Barros', '3d'),
  g('cielo_raso', 'Celeste Raso', 'photography'),
  g('dibujante_k', 'Karen Quispe', 'drawing'),
  g('grafito_9', 'Grafito 9', 'drawing'),
  g('pajaro_azul', 'Pájaro Azul', 'animation'),
  g('luz_de_neon', 'Luz Medina', 'digital-art'),
  g('lienzo_libre', 'Lisandro Prieto', 'painting'),
  g('carbon_puro', 'Carla Bonet', 'drawing'),
  g('ocre_dorado', 'Octavio Dorado', 'painting'),
  g('brisa_coral', 'Brisa Coral', 'dance'),
  g('pincel_sur', 'Martín del Sur', 'painting'),
  g('ciruela_art', 'Ciruela', 'digital-art'),
  g('trazo_fugaz', 'Fausto Trazzi', 'animation'),
  g('acrilico_mx', 'Ximena Acosta', 'painting'),
  g('eco_visual', 'Eco Visual', 'music-video'),
  g('linea_curva', 'Lina Curvelo', 'drawing'),
  g('mar_de_tinta', 'Mara Tintoré', 'drawing'),
  g('zen_doodle', 'Zen Doodle', 'drawing'),
  g('fresa_pop', 'Fresa Pop', 'digital-art'),
  g('lima_studio', 'Lima Studio', '3d'),
  g('atlas_arte', 'Atlas', '3d'),
  g('vinilo_rosa', 'Rosario Vinuesa', 'music-video'),
  g('sombra_clara', 'Clara Sombra', 'photography'),
  g('mil_colores', 'Mil Colores', 'painting'),
  g('nopal_ink', 'Nopal', 'drawing'),
  g('rubi_draws', 'Rubí Delgado', 'drawing'),
  // added for the populated demo
  g('cami_garabato', 'Camila Garay', 'drawing'),
  g('tomi_frames', 'Tomás Fraga', 'animation'),
  g('vale_pixel', 'Valeria Pizarro', 'digital-art'),
  g('nico_oleo', 'Nicolás Olea', 'painting'),
  g('juli_lente', 'Julieta Lenz', 'photography'),
  g('sofi_baila', 'Sofía Bailón', 'dance'),
  g('mati_render', 'Matías Rendón', '3d'),
  g('flor_tinta', 'Florencia Tinto', 'drawing'),
  g('santi_beats', 'Santiago Bermúdez', 'music-video'),
  g('ali_acuarela', 'Alicia Varela', 'painting'),
  g('bruno_3d', 'Bruno Treviño', '3d'),
  g('pau_dibuja', 'Paula Dibella', 'drawing'),
  g('lu_clicks', 'Lucía Klein', 'photography'),
  g('fede_motion', 'Federico Mota', 'animation'),
  g('meli_collage', 'Melina Collazo', 'digital-art'),
  g('joaco_spray', 'Joaquín Ríos', 'digital-art'),
  g('agus_lienzo', 'Agustina Lenci', 'painting'),
  g('rocio_danza', 'Rocío Danzi', 'dance'),
  g('emi_vector', 'Emiliano Vega', 'digital-art'),
  g('gonza_foto', 'Gonzalo Ferrer', 'photography'),
  g('delfi_draws', 'Delfina Drago', 'drawing'),
  g('ramiro_cgi', 'Ramiro Cáceres', '3d'),
  g('abril_pinta', 'Abril Pintos', 'painting'),
  g('lauti_loops', 'Lautaro Lupo', 'animation'),
  g('martu_sketch', 'Martina Esquivel', 'drawing'),
  g('franco_grano', 'Franco Granados', 'photography'),
  g('vicky_moves', 'Victoria Moreno', 'dance'),
  g('ivan_voxel', 'Iván Vázquez', '3d'),
  g('ceci_trazo', 'Cecilia Trazzi', 'drawing'),
  g('dami_noche', 'Damián Nocetti', 'photography'),
  g('mora_color', 'Mora Colombo', 'painting'),
  g('teo_animado', 'Teo Anaya', 'animation'),
  g('luz_pastel', 'Luz Pastor', 'digital-art'),
  g('gaspar_clay', 'Gaspar Clavijo', '3d'),
  g('pili_retratos', 'Pilar Retamal', 'painting'),
  g('benja_neon', 'Benjamín Neira', 'digital-art'),
  g('ines_grabado', 'Inés Grabois', 'drawing'),
  g('lucas_lente', 'Lucas Lentini', 'photography'),
  g('zoe_gouache', 'Zoe Gutiérrez', 'painting'),
  g('tadeo_flipbook', 'Tadeo Flores', 'animation'),
  g('olivia_ink', 'Olivia Insúa', 'drawing'),
  g('nacho_vhs', 'Ignacio Vélez', 'music-video'),
  g('renata_oleo', 'Renata Olmos', 'painting'),
  g('simon_lowpoly', 'Simón López', '3d'),
  g('maite_puntos', 'Maite Puntel', 'drawing'),
  g('kevin_breaking', 'Kevin Bravo', 'dance'),
  g('jaz_analogica', 'Jazmín Alonso', 'photography'),
  g('lola_stopmotion', 'Lola Estévez', 'animation'),
  g('facu_bocetos', 'Facundo Bosch', 'drawing'),
  g('nina_glitch', 'Nina Glinka', 'digital-art'),
  g('ambar_quiroga', 'Ámbar Quiroga', 'drawing'),
  g('pedro_crew', 'Pedro Cruz', 'dance'),
  g('maia_vinilo', 'Maia Villalba', 'music-video'),
  g('tiago_foto', 'Tiago Fonseca', 'photography'),
  g('noe_modelado', 'Noelia Moyano', '3d'),
  g('uma_murales', 'Uma Morales', 'painting'),
  g('ciro_cartoon', 'Ciro Cartagena', 'animation'),
  g('alma_pixel', 'Alma Pizzorno', 'digital-art'),
  g('dante_ritmo', 'Dante Ritter', 'music-video'),
  g('elena_carbon', 'Elena Carbonell', 'drawing'),
  g('joel_popping', 'Joel Pacheco', 'dance'),
  g('bianca_lente', 'Bianca Lentz', 'photography'),
  g('leo_isometrico', 'Leonel Isola', '3d'),
  g('sara_pastel', 'Sara Pastrana', 'painting'),
  g('milo_frames', 'Milo Franco', 'animation'),
  g('ari_garabatos', 'Ariana Garibaldi', 'drawing'),
  g('kai_neon', 'Kai Nakamura', 'digital-art'),
  g('paz_coreo', 'Paz Correa', 'dance'),
  g('gael_clip', 'Gael Lira', 'music-video'),
  g('ruth_ortega', 'Ruth Ortega', 'painting'),
];

const CITIES = [
  'Montevideo',
  'Córdoba',
  'Rosario',
  'Mendoza',
  'Lima',
  'Cusco',
  'Bogotá',
  'Medellín',
  'Cali',
  'Quito',
  'Guayaquil',
  'Santiago',
  'Valparaíso',
  'La Paz',
  'Cochabamba',
  'Asunción',
  'Ciudad de México',
  'Guadalajara',
  'Monterrey',
  'Oaxaca',
  'Madrid',
  'Barcelona',
  'Valencia',
  'Sevilla',
  'San José',
  'Panamá',
  'Santo Domingo',
  'San Juan',
  'Buenos Aires',
  'Mar del Plata',
  'Puebla',
  'Arequipa',
];

/** First person and gender-neutral, so any name fits. */
const CRAFT: Record<Skill, string[]> = {
  drawing: [
    'Dibujo con birome en cualquier papel que encuentre.',
    'Lleno cuadernos de ciudades y de gente en el colectivo.',
    'Tinta, café y mucho lápiz HB.',
    'Dibujo todos los días, aunque sea un garabato.',
  ],
  'digital-art': [
    'Ilustración digital y colores que no existen.',
    'Hago mundos en la tableta a la madrugada.',
    'Píxeles, gradientes y algún monstruo.',
    'Neón, criaturas raras y futuros posibles.',
  ],
  painting: [
    'Pinto al óleo los fines de semana.',
    'Acuarela y retratos de gente que quiero.',
    'Lienzos grandes, pinceles gastados.',
    'Gouache, murales y manchas de pintura en la ropa.',
  ],
  photography: [
    'Saco fotos de la calle con una 35 mm.',
    'Fotografía nocturna y días de lluvia.',
    'Hora azul, siempre.',
    'Rollo vencido y mucha paciencia.',
  ],
  '3d': [
    'Modelo cosas imposibles en Blender.',
    'Renders brillantes y objetos que flotan.',
    'Isométricos, plástico brillante y luz de estudio.',
    'Esferas, cubos y demasiadas horas de render.',
  ],
  dance: [
    'Bailo en mi cuarto y a veces en la calle.',
    'Danza urbana y coreos de domingo.',
    'Freestyle desde los 12.',
    'Popping, locking y mucho ensayo.',
  ],
  'music-video': [
    'Edito videoclips para bandas amigas.',
    'Hago visuales para la música que me gusta.',
    'Cámara en mano y mucho ritmo.',
    'Videoclips caseros con presupuesto cero.',
  ],
  animation: [
    'Animo cuadro por cuadro.',
    'Loops, rebotes y squash & stretch.',
    'Animación 2D y flipbooks.',
    'Doce dibujos por segundo, como corresponde.',
  ],
};

const EXTRAS = [
  '',
  '',
  'Primer torneo, nervios.',
  'Voto con el corazón.',
  'Siempre llego al límite del plazo.',
  'Me gustan los gatos y los atardeceres.',
  'Ganar no es todo, pero ayuda.',
  'Encargos por mensaje.',
  '',
  'Aprendiendo en público.',
];

export function bioOf(ghost: Ghost, index: number): string {
  const craft = CRAFT[ghost.skill][index % CRAFT[ghost.skill].length];
  const city = CITIES[(index * 7 + 3) % CITIES.length];
  const extra = EXTRAS[(index * 3 + 1) % EXTRAS.length];
  return [craft, `Desde ${city}.`, extra].filter(Boolean).join(' ');
}
