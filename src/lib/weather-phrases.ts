const SANTOS: Record<string, string> = {
  "1-1": "María Madre de Dios", "1-2": "San Basilio", "1-3": "Santa Genoveva",
  "1-4": "San Rigoberto", "1-5": "San Simeón", "1-6": "Santos Reyes Magos",
  "1-7": "San Raimundo", "1-8": "San Severino", "1-9": "San Julián",
  "1-10": "San Gonzalo", "1-11": "San Higinio", "1-12": "Santa Tatiana",
  "1-13": "San Hilario", "1-14": "San Félix", "1-15": "San Mauro",
  "1-16": "San Marcelo", "1-17": "San Antonio Abad", "1-18": "Santa Prisca",
  "1-19": "San Mario", "1-20": "San Sebastián", "1-21": "Santa Inés",
  "1-22": "San Vicente", "1-23": "San Ildefonso", "1-24": "San Francisco de Sales",
  "1-25": "Conversión de San Pablo", "1-26": "San Timoteo", "1-27": "Santa Ángela",
  "1-28": "Santo Tomás de Aquino", "1-29": "San Valero", "1-30": "Santa Martina",
  "1-31": "San Juan Bosco",
  "2-1": "Santa Brígida", "2-2": "Día de la Candelaria", "2-3": "San Blas",
  "2-4": "San Andrés Corsino", "2-5": "Santa Águeda", "2-6": "San Pablo Miki",
  "2-7": "San Ricardo", "2-8": "Santa Josefina", "2-9": "Santa Apolonia",
  "2-10": "Santa Escolástica", "2-11": "Virgen de Lourdes", "2-12": "Santa Eulalia",
  "2-13": "San Benigno", "2-14": "San Valentín", "2-15": "San Faustino",
  "2-16": "Santa Juliana", "2-17": "San Alejo", "2-18": "San Eladio",
  "2-19": "San Álvaro", "2-20": "San León", "2-21": "San Pedro Damián",
  "2-22": "Cátedra de San Pedro", "2-23": "San Policarpo", "2-24": "San Modesto",
  "2-25": "San Cesáreo", "2-26": "San Alejandro", "2-27": "San Gabriel",
  "2-28": "San Román", "2-29": "San Augusto",
  "3-1": "San David", "3-2": "San Simplicio", "3-3": "Santa Catalina",
  "3-4": "San Casimiro", "3-5": "San Adrián", "3-6": "Santa Coleta",
  "3-7": "Santo Tomás de Aquino", "3-8": "San Juan de Dios", "3-9": "Santa Francisca",
  "3-10": "San Simplicio", "3-11": "San Eulogio", "3-12": "San Gregorio Magno",
  "3-13": "San Rodrigo", "3-14": "Santa Matilde", "3-15": "San Raimundo",
  "3-16": "San Abraham", "3-17": "San Patricio", "3-18": "San Cirilo",
  "3-19": "San José", "3-20": "Santa Claudia", "3-21": "San Benito",
  "3-22": "Santa Lea", "3-23": "Santo Toribio", "3-24": "San Agapito",
  "3-25": "Anunciación del Señor", "3-26": "San Braulio", "3-27": "San Ruperto",
  "3-28": "San Sixto", "3-29": "San Eustasio", "3-30": "San Juan Clímaco",
  "3-31": "San Benjamín",
  "4-1": "San Hugo", "4-2": "San Francisco de Paula", "4-3": "San Ricardo",
  "4-4": "San Isidoro", "4-5": "San Vicente Ferrer", "4-6": "San Celestino",
  "4-7": "San Juan Bautista de la Salle", "4-8": "San Dionisio",
  "4-9": "Santa Casilda", "4-10": "San Ezequiel", "4-11": "San Estanislao",
  "4-12": "San Julio", "4-13": "San Martín", "4-14": "San Tiburcio",
  "4-15": "Santa Anastasia", "4-16": "Santa Bernardita", "4-17": "San Aniceto",
  "4-18": "San Perfecto", "4-19": "San León IX", "4-20": "Santa Inés de Montepulciano",
  "4-21": "San Anselmo", "4-22": "San Sotero", "4-23": "San Jorge",
  "4-24": "San Fidel", "4-25": "San Marcos", "4-26": "Virgen del Buen Consejo",
  "4-27": "Santa Zita", "4-28": "San Pedro Chanel", "4-29": "Santa Catalina de Siena",
  "4-30": "San Pío V",
  "5-1": "San José Obrero", "5-2": "San Atanasio", "5-3": "Santos Felipe y Santiago",
  "5-4": "Santa Mónica", "5-5": "San Hilario", "5-6": "San Juan ante Portam",
  "5-7": "Santa Flavia", "5-8": "Virgen de Luján", "5-9": "San Gregorio",
  "5-10": "San Juan de Ávila", "5-11": "San Mamerto", "5-12": "Santo Domingo de la Calzada",
  "5-13": "Virgen de Fátima", "5-14": "San Matías", "5-15": "San Isidro Labrador",
  "5-16": "San Juan Nepomuceno", "5-17": "San Pascual Bailón", "5-18": "San Félix",
  "5-19": "San Celestino", "5-20": "San Bernardino", "5-21": "San Cristóbal Magallanes",
  "5-22": "Santa Rita", "5-23": "San Juan Bautista Rossi", "5-24": "María Auxiliadora",
  "5-25": "San Beda", "5-26": "San Felipe Neri", "5-27": "San Agustín de Canterbury",
  "5-28": "San Germán", "5-29": "Santa Úrsula", "5-30": "San Fernando",
  "5-31": "Visitación de María",
  "6-1": "San Justino", "6-2": "San Marcelino", "6-3": "San Carlos Lwanga",
  "6-4": "Santa Clotilde", "6-5": "San Bonifacio", "6-6": "San Norberto",
  "6-7": "San Roberto", "6-8": "San Medardo", "6-9": "San Efrén",
  "6-10": "Santa Oliva", "6-11": "San Bernabé", "6-12": "San Juan de Sahagún",
  "6-13": "San Antonio de Padua", "6-14": "San Eliseo", "6-15": "San Vito",
  "6-16": "San Juan Francisco Regis", "6-17": "San Gregorio", "6-18": "San Marcos",
  "6-19": "San Romualdo", "6-20": "San Silverio", "6-21": "San Luis Gonzaga",
  "6-22": "San Paulino", "6-23": "San José Cafasso", "6-24": "San Juan Bautista",
  "6-25": "San Guillermo", "6-26": "San Pelayo", "6-27": "San Cirilo de Alejandría",
  "6-28": "San Ireneo", "6-29": "San Pedro y San Pablo", "6-30": "Santos Protomártires",
  "7-1": "San Aarón", "7-2": "San Martiniano", "7-3": "Santo Tomás",
  "7-4": "Santa Isabel de Portugal", "7-5": "San Antonio María Zaccaria",
  "7-6": "Santa María Goretti", "7-7": "San Fermín", "7-8": "San Adrián",
  "7-9": "San Nicolás", "7-10": "Santa Verónica", "7-11": "San Benito",
  "7-12": "San Juan Gualberto", "7-13": "San Enrique", "7-14": "San Camilo de Lelis",
  "7-15": "San Buenaventura", "7-16": "Virgen del Carmen", "7-17": "San Alejo",
  "7-18": "San Federico", "7-19": "Santa Marina", "7-20": "San Elías",
  "7-21": "San Lorenzo de Brindis", "7-22": "Santa María Magdalena",
  "7-23": "Santa Brígida", "7-24": "San Francisco Solano", "7-25": "Santiago Apóstol",
  "7-26": "San Joaquín y Santa Ana", "7-27": "San Celestino", "7-28": "San Pedro Poveda",
  "7-29": "Santa Marta", "7-30": "San Pedro Crisólogo", "7-31": "San Ignacio de Loyola",
  "8-1": "San Alfonso", "8-2": "San Eusebio", "8-3": "Santa Lidia",
  "8-4": "San Juan María Vianney", "8-5": "Virgen de las Nieves",
  "8-6": "Transfiguración del Señor", "8-7": "San Cayetano", "8-8": "Santo Domingo",
  "8-9": "Santa Teresa Benedicta", "8-10": "San Lorenzo", "8-11": "Santa Clara",
  "8-12": "Santa Juana de Chantal", "8-13": "San Ponciano", "8-14": "San Maximiliano",
  "8-15": "Asunción de María", "8-16": "San Esteban de Hungría", "8-17": "San Jacinto",
  "8-18": "Santa Elena", "8-19": "San Juan Eudes", "8-20": "San Bernardo",
  "8-21": "San Pío X", "8-22": "Santa María Reina", "8-23": "Santa Rosa de Lima",
  "8-24": "San Bartolomé", "8-25": "San Luis Rey de Francia", "8-26": "Santa Teresa de Jesús",
  "8-27": "Santa Mónica", "8-28": "San Agustín", "8-29": "Martirio de San Juan Bautista",
  "8-30": "Santa Rosa de Lima", "8-31": "San Ramón Nonato",
  "9-1": "San Gil", "9-2": "San Elpidio", "9-3": "San Gregorio Magno",
  "9-4": "Santa Rosalía", "9-5": "Santa Teresa de Calcuta", "9-6": "San Zacarías",
  "9-7": "Santa Regina", "9-8": "Natividad de María", "9-9": "San Pedro Claver",
  "9-10": "San Nicolás de Tolentino", "9-11": "San Jacinto", "9-12": "Dulce Nombre de María",
  "9-13": "San Juan Crisóstomo", "9-14": "Exaltación de la Santa Cruz",
  "9-15": "Virgen de los Dolores", "9-16": "San Cornelio", "9-17": "San Roberto Belarmino",
  "9-18": "San José de Cupertino", "9-19": "San Jenaro", "9-20": "San Andrés Kim",
  "9-21": "San Mateo", "9-22": "San Mauricio", "9-23": "San Pío de Pietrelcina",
  "9-24": "Virgen de la Merced", "9-25": "San Cleofás", "9-26": "San Cosme y San Damián",
  "9-27": "San Vicente de Paúl", "9-28": "San Lorenzo Ruiz", "9-29": "Santos Arcángeles",
  "9-30": "San Jerónimo",
  "10-1": "Santa Teresita del Niño Jesús", "10-2": "Santos Ángeles Custodios",
  "10-3": "San Francisco de Borja", "10-4": "San Francisco de Asís",
  "10-5": "San Froilán", "10-6": "San Bruno", "10-7": "Virgen del Rosario",
  "10-8": "Santa Pelagia", "10-9": "San Dionisio", "10-10": "San Francisco de Borja",
  "10-11": "San Juan XXIII", "10-12": "Virgen del Pilar",
  "10-13": "San Eduardo", "10-14": "San Calixto", "10-15": "Santa Teresa de Jesús",
  "10-16": "Santa Margarita", "10-17": "San Ignacio de Antioquía",
  "10-18": "San Lucas", "10-19": "San Pedro de Alcántara", "10-20": "Santa Irene",
  "10-21": "Santa Úrsula", "10-22": "San Juan Pablo II", "10-23": "San Juan de Capistrano",
  "10-24": "San Antonio María Claret", "10-25": "San Frutos", "10-26": "San Evaristo",
  "10-27": "San Sabas", "10-28": "San Simón y San Judas", "10-29": "San Narciso",
  "10-30": "San Alfonso Rodríguez", "10-31": "San Quintín",
  "11-1": "Todos los Santos", "11-2": "Fieles Difuntos",
  "11-3": "San Martín de Porres", "11-4": "San Carlos Borromeo",
  "11-5": "San Zacarías", "11-6": "San Leonardo", "11-7": "San Ernesto",
  "11-8": "San Godofredo", "11-9": "Dedicación de San Juan de Letrán",
  "11-10": "San León Magno", "11-11": "San Martín de Tours",
  "11-12": "San Josafat", "11-13": "San Leandro", "11-14": "San Serapio",
  "11-15": "San Alberto Magno", "11-16": "Santa Margarita de Escocia",
  "11-17": "Santa Isabel de Hungría", "11-18": "San Odón", "11-19": "San Rafael de la Salle",
  "11-20": "San Félix de Valois", "11-21": "Presentación de María",
  "11-22": "Santa Cecilia", "11-23": "San Clemente", "11-24": "San Andrés Dung-Lac",
  "11-25": "Santa Catalina de Alejandría", "11-26": "San Silvestre",
  "11-27": "Virgen de la Medalla Milagrosa", "11-28": "San Jaime",
  "11-29": "San Saturnino", "11-30": "San Andrés Apóstol",
  "12-1": "San Eloy", "12-2": "Santa Bibiana", "12-3": "San Francisco Javier",
  "12-4": "Santa Bárbara", "12-5": "San Sabas", "12-6": "San Nicolás de Bari",
  "12-7": "San Ambrosio", "12-8": "Inmaculada Concepción", "12-9": "San Juan Diego",
  "12-10": "Virgen de Loreto", "12-11": "San Dámaso", "12-12": "Virgen de Guadalupe",
  "12-13": "Santa Lucía", "12-14": "San Juan de la Cruz", "12-15": "San Valeriano",
  "12-16": "Santa Adelaida", "12-17": "San Lázaro", "12-18": "Virgen de la Esperanza",
  "12-19": "San Nemesio", "12-20": "Santo Domingo de Silos", "12-21": "San Pedro Canisio",
  "12-22": "Santa Francisca Cabrini", "12-23": "San Juan de Kety",
  "12-24": "Santa Adela", "12-25": "Natividad del Señor", "12-26": "San Esteban",
  "12-27": "San Juan Apóstol", "12-28": "Santos Inocentes", "12-29": "Santo Tomás Becket",
  "12-30": "San Sabino", "12-31": "San Silvestre",
};

export type WeatherInfo = {
  temperature: number;
  label: string;
  emoji: string;
  city: string;
};

const WEATHER_CACHE_KEY = "aguila_weather_cache_v1";
const WEATHER_CACHE_TTL_MS = 30 * 60 * 1000;
const FALLBACK_COORDS = { lat: 19.4326, lon: -99.1332, city: "CDMX" };

export function getSantoDelDia(date = new Date()): string | null {
  const key = `${date.getMonth() + 1}-${date.getDate()}`;
  return SANTOS[key] ?? null;
}

function mapOpenMeteo(code: number): { label: string; emoji: string } {
  if (code === 0) return { label: "Despejado", emoji: "☀️" };
  if ([1, 2].includes(code)) return { label: "Parcialmente nublado", emoji: "⛅" };
  if (code === 3) return { label: "Nublado", emoji: "☁️" };
  if ([45, 48].includes(code)) return { label: "Neblina", emoji: "🌫️" };
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return { label: "Lluvia", emoji: "🌧️" };
  if ([95, 96, 99].includes(code)) return { label: "Tormenta", emoji: "⛈️" };
  return { label: "Clima estable", emoji: "🌤️" };
}

export async function fetchWeatherSummary(): Promise<WeatherInfo> {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(WEATHER_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.data && typeof parsed.ts === "number" && Date.now() - parsed.ts < WEATHER_CACHE_TTL_MS) {
        return parsed.data as WeatherInfo;
      }
    }
  } catch {
    // Ignorar caché corrupta
  }

  let coords = FALLBACK_COORDS;
  if (typeof navigator !== "undefined" && navigator.geolocation) {
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error("timeout")), 4000);
        navigator.geolocation.getCurrentPosition(
          (p) => { window.clearTimeout(timer); resolve(p); },
          (e) => { window.clearTimeout(timer); reject(e); },
          { timeout: 3500, maximumAge: 300000 }
        );
      });
      coords = { lat: pos.coords.latitude, lon: pos.coords.longitude, city: "Tu ubicación" };
    } catch {
      coords = FALLBACK_COORDS;
    }
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.lat}&longitude=${coords.lon}&current=temperature_2m,weather_code&timezone=auto`;
    const res = await fetch(url);
    if (!res.ok) throw new Error("weather error");
    const json = await res.json();
    const temp = Math.round(Number(json?.current?.temperature_2m ?? 22));
    const mapped = mapOpenMeteo(Number(json?.current?.weather_code ?? 0));
    const data: WeatherInfo = { temperature: temp, label: mapped.label, emoji: mapped.emoji, city: coords.city };
    try {
      localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({ data, ts: Date.now() }));
    } catch {
      // Sin espacio en localStorage
    }
    return data;
  } catch {
    return { temperature: 22, label: "Clima estable", emoji: "🌤️", city: "México" };
  }
}

export function buildMotivationalPhrase({
  userName,
  weatherLabel,
  tempC,
  saint,
  stockCount,
  outOfStockCount,
}: {
  userName: string;
  weatherLabel?: string | null;
  tempC?: number | null;
  saint?: string | null;
  stockCount?: number | null;
  outOfStockCount?: number | null;
}): string {
  const firstName = (userName || "Campeón").trim().split(/\s+/)[0] || "Campeón";
  const cond = (weatherLabel || "").toLowerCase();
  const climateHint = cond.includes("lluv") || cond.includes("torment")
    ? " aunque llueva"
    : cond.includes("nubl")
      ? " aunque esté nublado"
      : cond.includes("despej") || cond.includes("sol")
        ? " con este gran sol"
        : "";
  const tempHint = typeof tempC === "number" ? ` (${tempC}°C)` : "";
  const stockHint =
    typeof outOfStockCount === "number" && outOfStockCount > 0
      ? ` Tienes ${outOfStockCount} agotado(s) por atender.`
      : typeof stockCount === "number" && stockCount > 0
        ? ` Anaquel activo con ${stockCount} productos.`
        : "";
  const saintHint = saint ? ` En día de ${saint}.` : "";

  return `¡${firstName}, hoy brillas${climateHint}${tempHint}! Tu orden en tienda marca la diferencia.${stockHint}${saintHint} ✨`;
}
