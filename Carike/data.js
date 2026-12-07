// Approximate catalogue of popular used-market models in India.
// Prices are ex-showroom (Rs lakh) for a mid variant of the petrol/manual base; fuel and gearbox adders are applied in engine.js.

const COLORS = {
  W: ['White', '#f5f5f5'],
  S: ['Silver', '#c0c4c9'],
  G: ['Grey', '#6f757c'],
  B: ['Black', '#1b1b1b'],
  R: ['Red', '#d62828'],
  U: ['Blue', '#1d5fbf'],
  N: ['Brown / Beige', '#a9784f'],
  O: ['Orange', '#f77f00'],
  E: ['Green', '#2e8b57'],
  Y: ['Yellow', '#f2c200'],
};

export const COLOR_LIST = Object.entries(COLORS).map(([key, [name, hex]]) => ({ key, name, hex }));

export const CITIES = [
  'Delhi NCR', 'Mumbai', 'Bengaluru', 'Hyderabad', 'Chennai', 'Pune', 'Kolkata',
  'Ahmedabad', 'Jaipur', 'Lucknow', 'Chandigarh', 'Kochi', 'Indore', 'Bhopal', 'Patna',
];

// "P D-2019 C+2020" = petrol always, diesel up to 2019, CNG from 2020.
function parseFuels(s) {
  return s.split(' ').map((t) => {
    const m = t.match(/^([PDCE])([+-])?(\d{4})?$/);
    return { code: m[1], from: m[2] === '+' ? +m[3] : 0, to: m[2] === '-' ? +m[3] : 0 };
  });
}

function parseMileage(s) {
  const out = {};
  for (const t of s.split(' ')) if (t.length > 1) out[t[0]] = +t.slice(1);
  return out;
}

const car = (make, model, cat, price, fuels, trans, mil, resale, colors, y0, y1 = 0) => ({
  kind: 'car', make, model, cat, price, fuels: parseFuels(fuels), trans: trans.split(''),
  mil: parseMileage(mil), resale, colors: colors.split(''), y0, y1,
});

const bike = (make, model, cat, price, cc, kmpl, resale, colors, y0, y1 = 0, fuel = 'P') => ({
  kind: 'bike', make, model, cat, price, cc, fuels: parseFuels(fuel),
  trans: [cat === 'Scooter' || cat === 'Electric' ? 'A' : 'M'],
  mil: fuel === 'E' ? {} : { P: kmpl }, resale, colors: colors.split(''), y0, y1,
});

export const CARS = [
  car('Maruti Suzuki', 'Alto K10', 'Hatchback', 4.4, 'P C+2019', 'MA', 'P22 C31', 1.0, 'WSRUG', 2016),
  car('Maruti Suzuki', 'S-Presso', 'Hatchback', 5.0, 'P C+2020', 'MA', 'P21 C31', 0.95, 'WSOGR', 2019),
  car('Maruti Suzuki', 'Wagon R', 'Hatchback', 5.9, 'P C+2019', 'MA', 'P21 C30', 1.0, 'WSGRUN', 2016),
  car('Maruti Suzuki', 'Celerio', 'Hatchback', 5.8, 'P C+2019', 'MA', 'P22 C31', 0.95, 'WSRUG', 2016),
  car('Maruti Suzuki', 'Swift', 'Hatchback', 7.0, 'P D-2019 C+2020', 'MA', 'P20 D24 C30', 1.02, 'WSGRUBO', 2016),
  car('Maruti Suzuki', 'Baleno', 'Hatchback', 7.9, 'P D-2019 C+2022', 'MA', 'P20 D24 C28', 1.0, 'WSGRUN', 2016),
  car('Maruti Suzuki', 'Dzire', 'Sedan', 7.8, 'P D-2019 C+2019', 'MA', 'P21 D25 C31', 1.02, 'WSGRN', 2016),
  car('Maruti Suzuki', 'Ertiga', 'MPV', 10.5, 'P D-2019 C+2019', 'MA', 'P17 D21 C25', 1.03, 'WSGRN', 2016),
  car('Maruti Suzuki', 'Brezza', 'SUV', 10.3, 'P D-2019 C+2023', 'MA', 'P17 D21 C25', 1.0, 'WSGRUO', 2016),
  car('Maruti Suzuki', 'Fronx', 'SUV', 8.8, 'P C+2023', 'MA', 'P20 C28', 0.98, 'WSGRUO', 2023),
  car('Maruti Suzuki', 'Grand Vitara', 'SUV', 13.5, 'P C+2023', 'MA', 'P20 C26', 1.0, 'WSGRN', 2022),

  car('Hyundai', 'Santro', 'Hatchback', 5.7, 'P C+2019', 'MA', 'P20 C30', 0.92, 'WSGRU', 2018, 2022),
  car('Hyundai', 'Grand i10 Nios', 'Hatchback', 7.0, 'P D-2022 C+2019', 'MA', 'P19 D23 C26', 0.97, 'WSGRUO', 2019),
  car('Hyundai', 'i20', 'Hatchback', 8.8, 'P D', 'MA', 'P18 D21', 0.97, 'WSGRUB', 2016),
  car('Hyundai', 'Aura', 'Sedan', 7.5, 'P D-2022 C+2020', 'MA', 'P20 D25 C28', 0.93, 'WSGRU', 2020),
  car('Hyundai', 'Verna', 'Sedan', 12.0, 'P D-2022', 'MA', 'P18 D22', 0.97, 'WSGRUB', 2016),
  car('Hyundai', 'Venue', 'SUV', 9.8, 'P D', 'MA', 'P17 D21', 0.98, 'WSGRUO', 2019),
  car('Hyundai', 'Creta', 'SUV', 14.5, 'P D', 'MA', 'P16 D19', 1.05, 'WSGBRU', 2016),

  car('Tata', 'Tiago', 'Hatchback', 6.0, 'P C+2022', 'MA', 'P19 C26', 0.9, 'WSGRU', 2016),
  car('Tata', 'Tigor', 'Sedan', 7.0, 'P C+2022', 'MA', 'P19 C26', 0.88, 'WSGRU', 2017),
  car('Tata', 'Altroz', 'Hatchback', 8.2, 'P D C+2023', 'MA', 'P18 D22 C23', 0.9, 'WGRUN', 2020),
  car('Tata', 'Punch', 'SUV', 7.8, 'P C+2023', 'MA', 'P19 C26', 0.94, 'WGRUO', 2021),
  car('Tata', 'Nexon', 'SUV', 10.8, 'P D', 'MA', 'P17 D21', 0.95, 'WSGRUY', 2017),
  car('Tata', 'Harrier', 'SUV', 18.0, 'D', 'MA', 'D16', 0.88, 'WGBRN', 2019),
  car('Tata', 'Nexon EV', 'SUV', 15.0, 'E', 'A', '', 0.78, 'WGBU', 2020),
  car('Tata', 'Tiago EV', 'Hatchback', 8.5, 'E', 'A', '', 0.75, 'WGU', 2022),

  car('Kia', 'Seltos', 'SUV', 14.0, 'P D', 'MA', 'P16 D20', 0.97, 'WSGBRN', 2019),
  car('Kia', 'Sonet', 'SUV', 9.8, 'P D', 'MA', 'P18 D22', 0.95, 'WSGBRU', 2020),

  car('Mahindra', 'XUV300', 'SUV', 10.5, 'P D', 'MA', 'P17 D20', 0.9, 'WSGRUB', 2019),
  car('Mahindra', 'Scorpio', 'SUV', 14.5, 'D', 'MA', 'D15', 1.05, 'WSGBRN', 2016),
  car('Mahindra', 'Thar', 'SUV', 15.0, 'P D', 'MA', 'P12 D15', 1.2, 'WGBRUN', 2020),
  car('Mahindra', 'XUV700', 'SUV', 18.5, 'P D', 'MA', 'P14 D17', 1.0, 'WSGBRU', 2021),
  car('Mahindra', 'Bolero', 'SUV', 10.0, 'D', 'M', 'D16', 1.0, 'WSGN', 2016),

  car('Honda', 'City', 'Sedan', 12.5, 'P D-2022', 'MA', 'P17 D22', 1.0, 'WSGBRN', 2016),
  car('Honda', 'Amaze', 'Sedan', 8.0, 'P D', 'MA', 'P18 D22', 0.95, 'WSGRN', 2016),

  car('Toyota', 'Innova Crysta', 'MPV', 20.0, 'P D', 'MA', 'P11 D14', 1.12, 'WSGBN', 2016),
  car('Toyota', 'Fortuner', 'SUV', 38.0, 'P D', 'MA', 'P10 D12', 1.1, 'WSGBN', 2016),
  car('Toyota', 'Glanza', 'Hatchback', 7.9, 'P C+2022', 'MA', 'P20 C28', 1.0, 'WSGRU', 2019),
  car('Toyota', 'Urban Cruiser Hyryder', 'SUV', 14.0, 'P C+2022', 'MA', 'P20 C26', 1.0, 'WSGRN', 2022),

  car('Renault', 'Kwid', 'Hatchback', 4.9, 'P', 'MA', 'P21', 0.82, 'WSGRO', 2016),
  car('Renault', 'Triber', 'MPV', 6.5, 'P', 'MA', 'P19', 0.85, 'WSGRN', 2019),
  car('Renault', 'Kiger', 'SUV', 7.5, 'P', 'MA', 'P19', 0.85, 'WGRUO', 2021),
  car('Nissan', 'Magnite', 'SUV', 7.0, 'P', 'MA', 'P19', 0.82, 'WSGRO', 2020),

  car('Volkswagen', 'Polo', 'Hatchback', 8.0, 'P', 'MA', 'P17', 0.85, 'WSGRN', 2016, 2022),
  car('Volkswagen', 'Virtus', 'Sedan', 13.0, 'P', 'MA', 'P18', 0.88, 'WSGRB', 2022),
  car('Skoda', 'Rapid', 'Sedan', 9.5, 'P D-2020', 'MA', 'P16 D20', 0.82, 'WSGRN', 2016, 2021),
  car('Skoda', 'Slavia', 'Sedan', 13.0, 'P', 'MA', 'P18', 0.9, 'WSGRN', 2022),
  car('Skoda', 'Kushaq', 'SUV', 14.0, 'P', 'MA', 'P16', 0.9, 'WSGRN', 2021),

  car('MG', 'Hector', 'SUV', 17.5, 'P D', 'MA', 'P14 D16', 0.85, 'WSGBR', 2019),
  car('MG', 'Astor', 'SUV', 13.0, 'P', 'MA', 'P15', 0.85, 'WSGRB', 2021),
  car('MG', 'ZS EV', 'SUV', 22.0, 'E', 'A', '', 0.75, 'WSGB', 2020),
  car('Ford', 'EcoSport', 'SUV', 9.5, 'P D', 'MA', 'P15 D20', 0.85, 'WSGRU', 2016, 2021),
];

export const BIKES = [
  bike('Hero', 'Splendor Plus', 'Commuter', 0.76, 97, 60, 1.05, 'BRUGS', 2016),
  bike('Hero', 'HF Deluxe', 'Commuter', 0.62, 97, 65, 1.0, 'BRUS', 2016),
  bike('Hero', 'Glamour', 'Commuter', 0.85, 125, 55, 0.95, 'BRUG', 2016),
  bike('Hero', 'Xtreme 160R', 'Sports', 1.25, 163, 45, 0.9, 'BRUN', 2020),
  bike('Hero', 'Xpulse 200', 'Adventure', 1.35, 200, 40, 0.9, 'BRUY', 2019),
  bike('Honda', 'Shine', 'Commuter', 0.82, 125, 55, 1.0, 'BRUG', 2016),
  bike('Honda', 'Unicorn', 'Commuter', 1.1, 160, 50, 1.0, 'BRUG', 2016),
  bike('Honda', 'CB Hornet 160R', 'Sports', 1.3, 163, 45, 0.9, 'BRUY', 2016),
  bike('Honda', "CB350 H'ness", 'Cruiser', 2.1, 348, 30, 1.0, 'BUWR', 2020),
  bike('Bajaj', 'Platina', 'Commuter', 0.7, 100, 70, 0.95, 'BRU', 2016),
  bike('Bajaj', 'Pulsar 150', 'Sports', 1.15, 149, 50, 1.0, 'BRUG', 2016),
  bike('Bajaj', 'Pulsar NS200', 'Sports', 1.55, 199, 40, 0.95, 'BRWY', 2016),
  bike('TVS', 'Apache RTR 160', 'Sports', 1.25, 160, 45, 0.95, 'BRUW', 2016),
  bike('TVS', 'Apache RTR 200 4V', 'Sports', 1.45, 197, 40, 0.95, 'BRUW', 2016),
  bike('TVS', 'Raider 125', 'Commuter', 1.0, 125, 55, 0.9, 'BRUY', 2021),
  bike('Yamaha', 'R15', 'Sports', 1.8, 155, 40, 1.0, 'BUWR', 2016),
  bike('Yamaha', 'FZ-S', 'Sports', 1.2, 149, 45, 0.95, 'BRUG', 2016),
  bike('Yamaha', 'MT-15', 'Sports', 1.7, 155, 40, 0.97, 'BUWG', 2019),
  bike('KTM', 'Duke 200', 'Sports', 2.0, 200, 35, 0.92, 'OWB', 2016),
  bike('KTM', 'Duke 390', 'Sports', 3.1, 373, 27, 0.9, 'OWB', 2016),
  bike('KTM', 'Adventure 390', 'Adventure', 3.5, 373, 27, 0.88, 'OWB', 2020),
  bike('Suzuki', 'Gixxer', 'Sports', 1.4, 155, 45, 0.9, 'BRUG', 2016),
  bike('Royal Enfield', 'Classic 350', 'Cruiser', 2.0, 349, 35, 1.1, 'BEGSN', 2016),
  bike('Royal Enfield', 'Bullet 350', 'Cruiser', 1.7, 346, 35, 1.05, 'BGRN', 2016),
  bike('Royal Enfield', 'Meteor 350', 'Cruiser', 2.1, 349, 35, 1.0, 'BRUN', 2020),
  bike('Royal Enfield', 'Hunter 350', 'Cruiser', 1.5, 349, 36, 1.0, 'GBRU', 2022),
  bike('Royal Enfield', 'Himalayan', 'Adventure', 2.2, 411, 30, 1.0, 'WGBEN', 2016),
  bike('Royal Enfield', 'Interceptor 650', 'Cruiser', 3.0, 648, 22, 1.0, 'BRUN', 2018),
  bike('Royal Enfield', 'Continental GT 650', 'Sports', 3.1, 648, 22, 0.98, 'BRUW', 2018),
  bike('Jawa', '42', 'Cruiser', 1.9, 294, 30, 0.9, 'BRUG', 2019),
  bike('Triumph', 'Speed 400', 'Sports', 2.4, 398, 28, 0.95, 'RBG', 2023),
  bike('Honda', 'Activa', 'Scooter', 0.8, 110, 50, 1.05, 'WRUGB', 2016),
  bike('TVS', 'Jupiter', 'Scooter', 0.82, 110, 50, 0.97, 'WRUGN', 2016),
  bike('Suzuki', 'Access 125', 'Scooter', 0.85, 125, 48, 1.0, 'WRUBG', 2016),
  bike('Yamaha', 'Fascino 125', 'Scooter', 0.85, 125, 50, 0.9, 'WRUGB', 2016),
  bike('TVS', 'Ntorq 125', 'Scooter', 0.9, 125, 45, 0.95, 'RUGWY', 2018),
  bike('Aprilia', 'SR 160', 'Scooter', 1.3, 160, 40, 0.85, 'RWB', 2019),
  bike('Ola', 'S1 Pro', 'Electric', 1.35, 0, 0, 0.7, 'WGBRN', 2021, 0, 'E'),
  bike('Ather', '450X', 'Electric', 1.45, 0, 0, 0.78, 'WGBUE', 2019, 0, 'E'),
  bike('TVS', 'iQube', 'Electric', 1.25, 0, 0, 0.75, 'WSGU', 2020, 0, 'E'),
  bike('Bajaj', 'Chetak', 'Electric', 1.25, 0, 0, 0.75, 'BNUG', 2020, 0, 'E'),
];
