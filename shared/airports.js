// Airports used by the app and the API worker. tz drives every clock shown to
// the user; cc + en are what hotel suppliers expect for a city search.
// [IATA, Arabic city, Arabic country, airport name, ISO country, English city, IANA tz, lat, lon, city code]

const RAW = [
  ['RUH', 'الرياض', 'السعودية', 'مطار الملك خالد الدولي', 'SA', 'Riyadh', 'Asia/Riyadh', 24.96, 46.7],
  ['JED', 'جدة', 'السعودية', 'مطار الملك عبدالعزيز الدولي', 'SA', 'Jeddah', 'Asia/Riyadh', 21.68, 39.16],
  ['DMM', 'الدمام', 'السعودية', 'مطار الملك فهد الدولي', 'SA', 'Dammam', 'Asia/Riyadh', 26.47, 49.8],
  ['MED', 'المدينة المنورة', 'السعودية', 'مطار الأمير محمد بن عبدالعزيز', 'SA', 'Medina', 'Asia/Riyadh', 24.55, 39.7],
  ['AHB', 'أبها', 'السعودية', 'مطار أبها الدولي', 'SA', 'Abha', 'Asia/Riyadh', 18.24, 42.66],
  ['TIF', 'الطائف', 'السعودية', 'مطار الطائف الدولي', 'SA', 'Taif', 'Asia/Riyadh', 21.48, 40.54],
  ['TUU', 'تبوك', 'السعودية', 'مطار الأمير سلطان بن عبدالعزيز', 'SA', 'Tabuk', 'Asia/Riyadh', 28.37, 36.62],
  ['ELQ', 'القصيم', 'السعودية', 'مطار الأمير نايف بن عبدالعزيز', 'SA', 'Buraydah', 'Asia/Riyadh', 26.3, 43.77],
  ['GIZ', 'جازان', 'السعودية', 'مطار الملك عبدالله', 'SA', 'Jazan', 'Asia/Riyadh', 16.9, 42.58],
  ['ULH', 'العلا', 'السعودية', 'مطار العلا الدولي', 'SA', 'AlUla', 'Asia/Riyadh', 26.48, 38.12],
  ['DXB', 'دبي', 'الإمارات', 'مطار دبي الدولي', 'AE', 'Dubai', 'Asia/Dubai', 25.25, 55.36],
  ['AUH', 'أبوظبي', 'الإمارات', 'مطار زايد الدولي', 'AE', 'Abu Dhabi', 'Asia/Dubai', 24.43, 54.65],
  ['SHJ', 'الشارقة', 'الإمارات', 'مطار الشارقة الدولي', 'AE', 'Sharjah', 'Asia/Dubai', 25.33, 55.52],
  ['DOH', 'الدوحة', 'قطر', 'مطار حمد الدولي', 'QA', 'Doha', 'Asia/Qatar', 25.27, 51.61],
  ['BAH', 'المنامة', 'البحرين', 'مطار البحرين الدولي', 'BH', 'Manama', 'Asia/Bahrain', 26.27, 50.63],
  ['KWI', 'الكويت', 'الكويت', 'مطار الكويت الدولي', 'KW', 'Kuwait City', 'Asia/Kuwait', 29.24, 47.97],
  ['MCT', 'مسقط', 'عُمان', 'مطار مسقط الدولي', 'OM', 'Muscat', 'Asia/Muscat', 23.59, 58.28],
  ['SLL', 'صلالة', 'عُمان', 'مطار صلالة', 'OM', 'Salalah', 'Asia/Muscat', 17.04, 54.09],
  ['CAI', 'القاهرة', 'مصر', 'مطار القاهرة الدولي', 'EG', 'Cairo', 'Africa/Cairo', 30.12, 31.41],
  ['HRG', 'الغردقة', 'مصر', 'مطار الغردقة الدولي', 'EG', 'Hurghada', 'Africa/Cairo', 27.18, 33.8],
  ['SSH', 'شرم الشيخ', 'مصر', 'مطار شرم الشيخ الدولي', 'EG', 'Sharm El Sheikh', 'Africa/Cairo', 27.98, 34.39],
  ['AMM', 'عمّان', 'الأردن', 'مطار الملكة علياء الدولي', 'JO', 'Amman', 'Asia/Amman', 31.72, 35.99],
  ['BEY', 'بيروت', 'لبنان', 'مطار رفيق الحريري الدولي', 'LB', 'Beirut', 'Asia/Beirut', 33.82, 35.49],
  ['IST', 'إسطنبول', 'تركيا', 'مطار إسطنبول', 'TR', 'Istanbul', 'Europe/Istanbul', 41.26, 28.74, 'IST'],
  ['SAW', 'إسطنبول', 'تركيا', 'مطار صبيحة كوكجن', 'TR', 'Istanbul', 'Europe/Istanbul', 40.9, 29.31, 'IST'],
  ['AYT', 'أنطاليا', 'تركيا', 'مطار أنطاليا', 'TR', 'Antalya', 'Europe/Istanbul', 36.9, 30.8],
  ['TZX', 'طرابزون', 'تركيا', 'مطار طرابزون', 'TR', 'Trabzon', 'Europe/Istanbul', 40.99, 39.79],
  ['TBS', 'تبليسي', 'جورجيا', 'مطار تبليسي الدولي', 'GE', 'Tbilisi', 'Asia/Tbilisi', 41.67, 44.95],
  ['GYD', 'باكو', 'أذربيجان', 'مطار حيدر علييف الدولي', 'AZ', 'Baku', 'Asia/Baku', 40.47, 50.05],
  ['LHR', 'لندن', 'المملكة المتحدة', 'مطار هيثرو', 'GB', 'London', 'Europe/London', 51.47, -0.45],
  ['CDG', 'باريس', 'فرنسا', 'مطار شارل ديغول', 'FR', 'Paris', 'Europe/Paris', 49.01, 2.55],
  ['FCO', 'روما', 'إيطاليا', 'مطار فيوميتشينو', 'IT', 'Rome', 'Europe/Rome', 41.8, 12.25],
  ['MXP', 'ميلانو', 'إيطاليا', 'مطار مالبينسا', 'IT', 'Milan', 'Europe/Rome', 45.63, 8.72],
  ['BCN', 'برشلونة', 'إسبانيا', 'مطار برشلونة', 'ES', 'Barcelona', 'Europe/Madrid', 41.3, 2.08],
  ['MAD', 'مدريد', 'إسبانيا', 'مطار باراخاس', 'ES', 'Madrid', 'Europe/Madrid', 40.47, -3.56],
  ['GVA', 'جنيف', 'سويسرا', 'مطار جنيف', 'CH', 'Geneva', 'Europe/Zurich', 46.24, 6.11],
  ['ZRH', 'زيورخ', 'سويسرا', 'مطار زيورخ', 'CH', 'Zurich', 'Europe/Zurich', 47.46, 8.55],
  ['VIE', 'فيينا', 'النمسا', 'مطار فيينا الدولي', 'AT', 'Vienna', 'Europe/Vienna', 48.11, 16.57],
  ['MUC', 'ميونخ', 'ألمانيا', 'مطار ميونخ', 'DE', 'Munich', 'Europe/Berlin', 48.35, 11.79],
  ['FRA', 'فرانكفورت', 'ألمانيا', 'مطار فرانكفورت', 'DE', 'Frankfurt', 'Europe/Berlin', 50.04, 8.56],
  ['AMS', 'أمستردام', 'هولندا', 'مطار سخيبول', 'NL', 'Amsterdam', 'Europe/Amsterdam', 52.31, 4.76],
  ['SJJ', 'سراييفو', 'البوسنة والهرسك', 'مطار سراييفو الدولي', 'BA', 'Sarajevo', 'Europe/Sarajevo', 43.82, 18.33],
  ['KUL', 'كوالالمبور', 'ماليزيا', 'مطار كوالالمبور الدولي', 'MY', 'Kuala Lumpur', 'Asia/Kuala_Lumpur', 2.74, 101.7],
  ['BKK', 'بانكوك', 'تايلاند', 'مطار سوفارنابومي', 'TH', 'Bangkok', 'Asia/Bangkok', 13.69, 100.75],
  ['HKT', 'بوكيت', 'تايلاند', 'مطار بوكيت الدولي', 'TH', 'Phuket', 'Asia/Bangkok', 8.11, 98.32],
  ['DPS', 'بالي', 'إندونيسيا', 'مطار نغوراه راي', 'ID', 'Bali', 'Asia/Makassar', -8.75, 115.17],
  ['CGK', 'جاكرتا', 'إندونيسيا', 'مطار سوكارنو هاتا', 'ID', 'Jakarta', 'Asia/Jakarta', -6.13, 106.66],
  ['SIN', 'سنغافورة', 'سنغافورة', 'مطار شانغي', 'SG', 'Singapore', 'Asia/Singapore', 1.36, 103.99],
  ['MLE', 'ماليه', 'المالديف', 'مطار فيلانا الدولي', 'MV', 'Male', 'Indian/Maldives', 4.19, 73.53],
  ['CMB', 'كولومبو', 'سريلانكا', 'مطار باندارانايكا', 'LK', 'Colombo', 'Asia/Colombo', 7.18, 79.88],
  ['BOM', 'مومباي', 'الهند', 'مطار تشاتراباتي شيفاجي', 'IN', 'Mumbai', 'Asia/Kolkata', 19.09, 72.87],
  ['DEL', 'دلهي', 'الهند', 'مطار إنديرا غاندي', 'IN', 'Delhi', 'Asia/Kolkata', 28.56, 77.1],
  ['ISB', 'إسلام آباد', 'باكستان', 'مطار إسلام آباد الدولي', 'PK', 'Islamabad', 'Asia/Karachi', 33.55, 72.83],
  ['KHI', 'كراتشي', 'باكستان', 'مطار جناح الدولي', 'PK', 'Karachi', 'Asia/Karachi', 24.91, 67.16],
  ['DAC', 'دكا', 'بنغلاديش', 'مطار شاه جلال', 'BD', 'Dhaka', 'Asia/Dhaka', 23.84, 90.4],
  ['CAS', 'الدار البيضاء', 'المغرب', 'مطار محمد الخامس', 'MA', 'Casablanca', 'Africa/Casablanca', 33.37, -7.59],
  ['RAK', 'مراكش', 'المغرب', 'مطار مراكش المنارة', 'MA', 'Marrakech', 'Africa/Casablanca', 31.6, -8.04],
  ['TUN', 'تونس', 'تونس', 'مطار تونس قرطاج', 'TN', 'Tunis', 'Africa/Tunis', 36.85, 10.23],
  ['NBO', 'نيروبي', 'كينيا', 'مطار جومو كينياتا', 'KE', 'Nairobi', 'Africa/Nairobi', -1.32, 36.93],
  ['ADD', 'أديس أبابا', 'إثيوبيا', 'مطار بولي الدولي', 'ET', 'Addis Ababa', 'Africa/Addis_Ababa', 8.98, 38.8],
  ['ICN', 'سيول', 'كوريا الجنوبية', 'مطار إنتشون', 'KR', 'Seoul', 'Asia/Seoul', 37.46, 126.44],
  ['NRT', 'طوكيو', 'اليابان', 'مطار ناريتا', 'JP', 'Tokyo', 'Asia/Tokyo', 35.77, 140.39],
  ['JFK', 'نيويورك', 'الولايات المتحدة', 'مطار جون كينيدي', 'US', 'New York', 'America/New_York', 40.64, -73.78],
];

export const AIRPORTS = RAW.map(([c, city, country, name, cc, en, tz, lat, lon, cityCode]) => ({
  c, city, country, name, cc, en, tz, lat, lon, cityCode: cityCode || c,
}));

export const AP = Object.fromEntries(AIRPORTS.map((a) => [a.c, a]));

export const POPULAR = ['RUH', 'JED', 'DMM', 'DXB', 'CAI', 'IST', 'LHR', 'KUL', 'TBS', 'BKK'];

/** One entry per city for hotel search (SAW folds into IST). */
export const HOTEL_CITIES = AIRPORTS.filter((a) => a.cityCode === a.c).map((a) => a.c);

export const isIata = (s) => typeof s === 'string' && /^[A-Z]{3}$/.test(s) && Boolean(AP[s]);

export function km(a, b) {
  const t = Math.PI / 180;
  const dl = (b.lat - a.lat) * t;
  const dn = (b.lon - a.lon) * t;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dn / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** Time zone for an airport code; unknown airports fall back to UTC. */
export const tzOf = (code) => (AP[code] ? AP[code].tz : 'UTC');
