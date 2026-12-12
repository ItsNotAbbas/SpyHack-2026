/*
 * ASTRA star catalogue.
 * Positions: ICRS / J2000.0 mean places as published in the Hipparcos catalogue
 * (ESA 1997, via SIMBAD). Magnitudes: Johnson V. HIP = Hipparcos catalogue number.
 * Line figures follow the conventional IAU / Sky & Telescope stick figures.
 * Bundled locally: no network access is ever needed.
 */
(function (root) {
  'use strict';

  // [key, proper name, Bayer designation, HIP, RA (h m s), Dec (d m s), V mag]
  const RAW = {
    ORI: {
      name: 'Orion', genitive: 'Orionis', note: 'The Hunter. Winter anchor of the northern sky; straddles the celestial equator.',
      stars: [
        ['betelgeuse', 'Betelgeuse', 'α Ori', 27989, '05 55 10.305', '+07 24 25.43', 0.42],
        ['rigel', 'Rigel', 'β Ori', 24436, '05 14 32.272', '-08 12 05.90', 0.13],
        ['bellatrix', 'Bellatrix', 'γ Ori', 25336, '05 25 07.863', '+06 20 58.93', 1.64],
        ['mintaka', 'Mintaka', 'δ Ori', 25930, '05 32 00.400', '-00 17 56.74', 2.23],
        ['alnilam', 'Alnilam', 'ε Ori', 26311, '05 36 12.813', '-01 12 06.91', 1.69],
        ['alnitak', 'Alnitak', 'ζ Ori', 26727, '05 40 45.527', '-01 56 33.26', 1.77],
        ['saiph', 'Saiph', 'κ Ori', 27366, '05 47 45.389', '-09 40 10.58', 2.09],
        ['meissa', 'Meissa', 'λ Ori', 26207, '05 35 08.277', '+09 56 02.96', 3.33],
      ],
      lines: [['meissa', 'betelgeuse'], ['meissa', 'bellatrix'], ['betelgeuse', 'alnitak'], ['bellatrix', 'mintaka'],
        ['mintaka', 'alnilam'], ['alnilam', 'alnitak'], ['alnitak', 'saiph'], ['mintaka', 'rigel']],
    },
    UMA: {
      name: 'Ursa Major', genitive: 'Ursae Majoris', note: 'The Great Bear. The Big Dipper asterism; Merak→Dubhe points to Polaris.',
      stars: [
        ['dubhe', 'Dubhe', 'α UMa', 54061, '11 03 43.672', '+61 45 03.72', 1.79],
        ['merak', 'Merak', 'β UMa', 53910, '11 01 50.477', '+56 22 56.73', 2.37],
        ['phecda', 'Phecda', 'γ UMa', 58001, '11 53 49.847', '+53 41 41.14', 2.44],
        ['megrez', 'Megrez', 'δ UMa', 59774, '12 15 25.561', '+57 01 57.42', 3.31],
        ['alioth', 'Alioth', 'ε UMa', 62956, '12 54 01.750', '+55 57 35.36', 1.77],
        ['mizar', 'Mizar', 'ζ UMa', 65378, '13 23 55.540', '+54 55 31.27', 2.27],
        ['alkaid', 'Alkaid', 'η UMa', 67301, '13 47 32.438', '+49 18 47.76', 1.86],
      ],
      lines: [['dubhe', 'merak'], ['merak', 'phecda'], ['phecda', 'megrez'], ['megrez', 'dubhe'],
        ['megrez', 'alioth'], ['alioth', 'mizar'], ['mizar', 'alkaid']],
    },
    UMI: {
      name: 'Ursa Minor', genitive: 'Ursae Minoris', note: 'The Little Bear. Polaris lies within 0.7° of the north celestial pole (J2000).',
      stars: [
        ['polaris', 'Polaris', 'α UMi', 11767, '02 31 49.09', '+89 15 50.8', 1.98],
        ['kochab', 'Kochab', 'β UMi', 72607, '14 50 42.326', '+74 09 19.81', 2.08],
        ['pherkad', 'Pherkad', 'γ UMi', 75097, '15 20 43.716', '+71 50 02.46', 3.05],
        ['yildun', 'Yildun', 'δ UMi', 85822, '17 32 12.997', '+86 35 11.26', 4.35],
        ['eps_umi', 'ε UMi', 'ε UMi', 82080, '16 45 58.24', '+82 02 14.1', 4.21],
        ['zeta_umi', 'ζ UMi', 'ζ UMi', 77055, '15 44 03.519', '+77 47 40.18', 4.32],
        ['eta_umi', 'η UMi', 'η UMi', 79822, '16 17 30.287', '+75 45 19.19', 4.95],
      ],
      lines: [['polaris', 'yildun'], ['yildun', 'eps_umi'], ['eps_umi', 'zeta_umi'], ['zeta_umi', 'kochab'],
        ['kochab', 'pherkad'], ['pherkad', 'eta_umi'], ['eta_umi', 'zeta_umi']],
    },
    CAS: {
      name: 'Cassiopeia', genitive: 'Cassiopeiae', note: 'The Queen. Circumpolar "W" opposite the Big Dipper across the pole.',
      stars: [
        ['caph', 'Caph', 'β Cas', 746, '00 09 10.685', '+59 08 59.21', 2.28],
        ['schedar', 'Schedar', 'α Cas', 3179, '00 40 30.441', '+56 32 14.39', 2.24],
        ['navi', 'Navi', 'γ Cas', 4427, '00 56 42.532', '+60 43 00.27', 2.47],
        ['ruchbah', 'Ruchbah', 'δ Cas', 6686, '01 25 48.951', '+60 14 07.02', 2.68],
        ['segin', 'Segin', 'ε Cas', 8886, '01 54 23.726', '+63 40 12.36', 3.38],
      ],
      lines: [['caph', 'schedar'], ['schedar', 'navi'], ['navi', 'ruchbah'], ['ruchbah', 'segin']],
    },
    CYG: {
      name: 'Cygnus', genitive: 'Cygni', note: 'The Swan / Northern Cross, flying along the summer Milky Way.',
      stars: [
        ['deneb', 'Deneb', 'α Cyg', 102098, '20 41 25.915', '+45 16 49.22', 1.25],
        ['sadr', 'Sadr', 'γ Cyg', 100453, '20 22 13.702', '+40 15 24.04', 2.23],
        ['albireo', 'Albireo', 'β¹ Cyg', 95947, '19 30 43.281', '+27 57 34.85', 3.08],
        ['fawaris', 'Fawaris', 'δ Cyg', 97165, '19 44 58.478', '+45 07 50.92', 2.87],
        ['aljanah', 'Aljanah', 'ε Cyg', 102488, '20 46 12.683', '+33 58 12.92', 2.48],
        ['zeta_cyg', 'ζ Cyg', 'ζ Cyg', 104732, '21 12 56.186', '+30 13 36.90', 3.21],
      ],
      lines: [['deneb', 'sadr'], ['sadr', 'albireo'], ['fawaris', 'sadr'], ['sadr', 'aljanah'], ['aljanah', 'zeta_cyg']],
    },
    SCO: {
      name: 'Scorpius', genitive: 'Scorpii', note: 'The Scorpion. Red supergiant Antares marks its heart; low from northern latitudes.',
      stars: [
        ['acrab', 'Acrab', 'β¹ Sco', 78820, '16 05 26.231', '-19 48 19.63', 2.62],
        ['dschubba', 'Dschubba', 'δ Sco', 78401, '16 00 20.005', '-22 37 18.14', 2.29],
        ['fang', 'Fang', 'π Sco', 78265, '15 58 51.113', '-26 06 50.79', 2.89],
        ['alniyat', 'Alniyat', 'σ Sco', 80112, '16 21 11.316', '-25 35 34.05', 2.90],
        ['antares', 'Antares', 'α Sco', 80763, '16 29 24.459', '-26 25 55.21', 1.06],
        ['paikauhale', 'Paikauhale', 'τ Sco', 81266, '16 35 52.953', '-28 12 57.66', 2.82],
        ['larawag', 'Larawag', 'ε Sco', 82396, '16 50 09.810', '-34 17 35.63', 2.29],
        ['xamidimura', 'Xamidimura', 'μ¹ Sco', 82514, '16 51 52.231', '-38 02 50.57', 3.08],
        ['eta_sco', 'η Sco', 'η Sco', 84143, '17 12 09.196', '-43 14 21.09', 3.33],
        ['sargas', 'Sargas', 'θ Sco', 86228, '17 37 19.129', '-42 59 52.18', 1.86],
        ['girtab', 'Girtab', 'κ Sco', 86670, '17 42 29.275', '-39 01 47.94', 2.39],
        ['shaula', 'Shaula', 'λ Sco', 85927, '17 33 36.520', '-37 06 13.76', 1.62],
        ['lesath', 'Lesath', 'υ Sco', 85696, '17 30 45.837', '-37 17 44.93', 2.69],
      ],
      lines: [['acrab', 'dschubba'], ['dschubba', 'fang'], ['dschubba', 'alniyat'], ['alniyat', 'antares'],
        ['antares', 'paikauhale'], ['paikauhale', 'larawag'], ['larawag', 'xamidimura'], ['xamidimura', 'eta_sco'],
        ['eta_sco', 'sargas'], ['sargas', 'girtab'], ['girtab', 'shaula'], ['shaula', 'lesath']],
    },
    LEO: {
      name: 'Leo', genitive: 'Leonis', note: 'The Lion. The "Sickle" asterism ends in Regulus, almost on the ecliptic.',
      stars: [
        ['regulus', 'Regulus', 'α Leo', 49669, '10 08 22.311', '+11 58 01.95', 1.35],
        ['eta_leo', 'η Leo', 'η Leo', 49583, '10 07 19.952', '+16 45 45.59', 3.48],
        ['algieba', 'Algieba', 'γ¹ Leo', 50583, '10 19 58.355', '+19 50 29.36', 2.08],
        ['adhafera', 'Adhafera', 'ζ Leo', 50335, '10 16 41.416', '+23 25 02.32', 3.43],
        ['rasalas', 'Rasalas', 'μ Leo', 48455, '09 52 45.817', '+26 00 25.03', 3.88],
        ['eps_leo', 'Ras Elased', 'ε Leo', 47908, '09 45 51.073', '+23 46 27.32', 2.98],
        ['zosma', 'Zosma', 'δ Leo', 54872, '11 14 06.501', '+20 31 25.38', 2.56],
        ['chertan', 'Chertan', 'θ Leo', 54879, '11 14 14.405', '+15 25 46.45', 3.33],
        ['denebola', 'Denebola', 'β Leo', 57632, '11 49 03.578', '+14 34 19.41', 2.13],
      ],
      lines: [['regulus', 'eta_leo'], ['eta_leo', 'algieba'], ['algieba', 'adhafera'], ['adhafera', 'rasalas'],
        ['rasalas', 'eps_leo'], ['algieba', 'zosma'], ['zosma', 'denebola'], ['denebola', 'chertan'],
        ['chertan', 'regulus'], ['chertan', 'zosma']],
    },
    AND: {
      name: 'Andromeda', genitive: 'Andromedae', note: 'The Chained Princess. Alpheratz is shared with the Great Square of Pegasus.',
      stars: [
        ['alpheratz', 'Alpheratz', 'α And', 677, '00 08 23.260', '+29 05 25.55', 2.06],
        ['delta_and', 'δ And', 'δ And', 3092, '00 39 19.675', '+30 51 39.68', 3.27],
        ['mirach', 'Mirach', 'β And', 5447, '01 09 43.924', '+35 37 14.01', 2.05],
        ['almach', 'Almach', 'γ¹ And', 9640, '02 03 53.953', '+42 19 47.01', 2.10],
        ['pi_and', 'π And', 'π And', 2912, '00 36 52.850', '+33 43 09.60', 4.36],
        ['mu_and', 'μ And', 'μ And', 4436, '00 56 45.212', '+38 29 57.64', 3.87],
        ['nu_and', 'ν And', 'ν And', 3881, '00 49 48.847', '+41 04 44.08', 4.53],
      ],
      lines: [['alpheratz', 'delta_and'], ['delta_and', 'mirach'], ['mirach', 'almach'], ['alpheratz', 'pi_and'],
        ['mirach', 'mu_and'], ['mu_and', 'nu_and']],
    },
    LYR: {
      name: 'Lyra', genitive: 'Lyrae', note: 'The Lyre. Vega, fifth-brightest star, will be the pole star c. 13,700 CE.',
      stars: [
        ['vega', 'Vega', 'α Lyr', 91262, '18 36 56.336', '+38 47 01.28', 0.03],
        ['eps_lyr', 'ε¹ Lyr', 'ε¹ Lyr', 91919, '18 44 20.340', '+39 40 12.40', 5.06],
        ['zeta_lyr', 'ζ¹ Lyr', 'ζ¹ Lyr', 91971, '18 44 46.346', '+37 36 18.39', 4.36],
        ['sheliak', 'Sheliak', 'β Lyr', 92420, '18 50 04.795', '+33 21 45.61', 3.52],
        ['sulafat', 'Sulafat', 'γ Lyr', 93194, '18 58 56.622', '+32 41 22.40', 3.25],
        ['delta_lyr', 'δ² Lyr', 'δ² Lyr', 92791, '18 54 30.283', '+36 53 55.02', 4.30],
      ],
      lines: [['vega', 'eps_lyr'], ['vega', 'zeta_lyr'], ['zeta_lyr', 'sheliak'], ['sheliak', 'sulafat'],
        ['sulafat', 'delta_lyr'], ['delta_lyr', 'zeta_lyr']],
    },
    CRU: {
      name: 'Crux', genitive: 'Crucis', note: 'The Southern Cross. Gacrux→Acrux points toward the south celestial pole.',
      stars: [
        ['acrux', 'Acrux', 'α¹ Cru', 60718, '12 26 35.896', '-63 05 56.73', 0.76],
        ['mimosa', 'Mimosa', 'β Cru', 62434, '12 47 43.269', '-59 41 19.58', 1.25],
        ['gacrux', 'Gacrux', 'γ Cru', 61084, '12 31 09.960', '-57 06 47.57', 1.64],
        ['imai', 'Imai', 'δ Cru', 59747, '12 15 08.717', '-58 44 56.14', 2.79],
        ['ginan', 'Ginan', 'ε Cru', 60260, '12 21 21.609', '-60 24 04.13', 3.59],
      ],
      lines: [['gacrux', 'acrux'], ['imai', 'mimosa']],
    },
    CMA: {
      name: 'Canis Major', genitive: 'Canis Majoris', note: 'The Great Dog. Sirius is the brightest star in the night sky.',
      stars: [
        ['sirius', 'Sirius', 'α CMa', 32349, '06 45 08.917', '-16 42 58.02', -1.46],
        ['mirzam', 'Mirzam', 'β CMa', 30324, '06 22 41.985', '-17 57 21.31', 1.98],
        ['omicron2_cma', 'ο² CMa', 'ο² CMa', 34045, '07 03 01.473', '-23 49 59.85', 3.02],
        ['wezen', 'Wezen', 'δ CMa', 34444, '07 08 23.485', '-26 23 35.52', 1.83],
        ['adhara', 'Adhara', 'ε CMa', 33579, '06 58 37.548', '-28 58 19.51', 1.50],
        ['aludra', 'Aludra', 'η CMa', 35904, '07 24 05.703', '-29 18 11.18', 2.45],
        ['furud', 'Furud', 'ζ CMa', 30122, '06 20 18.792', '-30 03 48.12', 3.02],
      ],
      lines: [['mirzam', 'sirius'], ['sirius', 'omicron2_cma'], ['omicron2_cma', 'wezen'], ['wezen', 'adhara'],
        ['adhara', 'furud'], ['wezen', 'aludra']],
    },
  };

  function sexToDeg(s, hours) {
    const t = s.trim();
    const sign = t[0] === '-' ? -1 : 1;
    const [a, b, c] = t.replace(/^[+-]/, '').split(/\s+/).map(Number);
    const v = sign * (a + b / 60 + c / 3600);
    return hours ? v * 15 : v;
  }

  // Constellation IDs are kept in this canonical order everywhere (fingerprint order is sorted IDs).
  const CONSTELLATIONS = Object.keys(RAW).map((id) => {
    const c = RAW[id];
    const stars = c.stars.map(([key, name, bayer, hip, ra, dec, mag]) => ({
      key, name, bayer, hip, raStr: ra, decStr: dec, mag,
      ra: sexToDeg(ra, true), dec: sexToDeg(dec, false), // degrees, J2000
    }));
    const keys = new Set(stars.map((s) => s.key));
    c.lines.forEach(([a, b]) => { if (!keys.has(a) || !keys.has(b)) throw new Error(`catalog: bad line ${id} ${a}-${b}`); });
    return { id, name: c.name, genitive: c.genitive, note: c.note, stars, lines: c.lines };
  });
  const BY_ID = Object.fromEntries(CONSTELLATIONS.map((c) => [c.id, c]));

  const api = { CONSTELLATIONS, BY_ID, sexToDeg, SOURCE: 'Hipparcos (ESA 1997), ICRS J2000.0, via SIMBAD' };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AstraCatalog = api;
})(typeof self !== 'undefined' ? self : this);
