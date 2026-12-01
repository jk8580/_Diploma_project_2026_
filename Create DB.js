const SESSION_KEY = "logisticDB_authenticated";
const ROUTE_KEY = "logisticDB_routes";

let optimizedRoute = null;

if (sessionStorage.getItem(SESSION_KEY) !== "true") {
    location.replace("Login.html");
}
const form = document.getElementById("routeForm");
const errorElement = document.getElementById("error");
const optimizeBtn = document.getElementById("optimizeBtn");
const results = document.getElementById("results");

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
function parseDeliveries(value) {
    const lines = value
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

    if (lines.length === 0) {
        throw new Error("Додайте хоча б один пункт доставки.");
    }

    if (lines.length > 20) {
        throw new Error("Для одного розрахунку дозволено не більше 20 пунктів доставки.");
    }
    return lines.map((line, index) => {
        const parts = line.split(";").map(x => x.trim());
        if (parts.length !== 3) {
            throw new Error(
                `Рядок ${index + 1}: використовуйте формат Назва; адреса; вага.`
            );
        }
        const [name, address, weightText] = parts;
        const weight = Number(weightText.replace(",", "."));
        if (!name || !address || address.length < 5) {
            throw new Error(
                `Рядок ${index + 1}: перевірте назву та адресу пункту.`
            );
        }

        if (!Number.isFinite(weight) || weight <= 0) {
            throw new Error(
                `Рядок ${index + 1}: вага вантажу повинна бути числом більше нуля.`
            );
        }

        return {
            name,
            address,
            weight
        };
    });
}

async function geocodeAddress(address) {

    const url =
        "https://nominatim.openstreetmap.org/search?" +
        new URLSearchParams({
            q: address,
            format: "jsonv2",
            limit: "1",
            countrycodes: "ua"
        });

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Сервіс пошуку адрес тимчасово недоступний.");
    }

    const data = await response.json();

    if (!data.length) {
        throw new Error(
            `Не вдалося знайти адресу: ${address}. Перевірте її написання.`
        );
    }

    return {
        lat: Number(data[0].lat),
        lon: Number(data[0].lon),
        displayName: data[0].display_name
    };
}

async function getDistanceMatrix(points) {

    const coordinates = points
        .map(point => `${point.lon},${point.lat}`)
        .join(";");

    const url =
        `https://router.project-osrm.org/table/v1/driving/${coordinates}` +
        "?annotations=distance";

    const response = await fetch(url);

    if (!response.ok) {
        throw new Error("Не вдалося отримати відстані між пунктами.");
    }

    const data = await response.json();

    if (
        data.code !== "Ok" ||
        !Array.isArray(data.distances)
    ) {
        throw new Error("Сервіс маршрутів не повернув матрицю відстаней.");
    }

    const matrix = data.distances;

    for (let i = 0; i < matrix.length; i++) {
        for (let j = 0; j < matrix.length; j++) {
            if (
                i !== j &&
                (!Number.isFinite(matrix[i][j]) || matrix[i][j] <= 0)
            ) {
                throw new Error(
                    "Не вдалося визначити автомобільний маршрут між деякими адресами."
                );
            }
        }
    }

    return matrix;
}

function calculateDistance(route, matrix) {

    let total = 0;

    for (let i = 0; i < route.length - 1; i++) {
        total += matrix[route[i]][route[i + 1]];
    }

    return total;
}
function antColonyOptimization(matrix, iterations, antCount) {

    const count = matrix.length;

    const alpha = 1;
    const beta = 3;
    const evaporation = 0.5;
    const depositFactor = 100;

    const pheromone = Array.from(
        { length: count },
        () => Array(count).fill(1)
    );

    let bestRoute = null;
    let bestDistance = Infinity;

    for (let iteration = 0; iteration < iterations; iteration++) {

        const routes = [];

        for (let ant = 0; ant < antCount; ant++) {

            const route = [0];
            const visited = new Set([0]);

            while (route.length < count) {

                const current = route[route.length - 1];

                const candidates = [];

                for (let next = 1; next < count; next++) {

                    if (!visited.has(next)) {

                        const distance = matrix[current][next];

                        const heuristic = 1 / Math.max(distance, 1);

                        const probability =
                            Math.pow(pheromone[current][next], alpha) *
                            Math.pow(heuristic, beta);

                        candidates.push({
                            index: next,
                            probability
                        });
                    }
                }

                const totalProbability = candidates.reduce(
                    (sum, item) => sum + item.probability,
                    0
                );

                if (!candidates.length || totalProbability <= 0) {
                    throw new Error("Не вдалося сформувати маршрут.");
                }

                let random = Math.random() * totalProbability;
                let selected = candidates[candidates.length - 1].index;

                for (const candidate of candidates) {

                    random -= candidate.probability;

                    if (random <= 0) {
                        selected = candidate.index;
                        break;
                    }
                }

                route.push(selected);
                visited.add(selected);
            }

            const distance = calculateDistance(route, matrix);

            routes.push({
                route,
                distance
            });

            if (distance < bestDistance) {
                bestDistance = distance;
                bestRoute = [...route];
            }
        }

        for (let i = 0; i < count; i++) {
            for (let j = 0; j < count; j++) {
                pheromone[i][j] *= (1 - evaporation);
            }
        }

        routes.sort((a, b) => a.distance - b.distance);

        const eliteCount = Math.max(1, Math.ceil(antCount * 0.2));

        for (const result of routes.slice(0, eliteCount)) {

            const deposit = depositFactor / Math.max(result.distance, 1);

            for (let i = 0; i < result.route.length - 1; i++) {

                const from = result.route[i];
                const to = result.route[i + 1];

                pheromone[from][to] += deposit;
                pheromone[to][from] += deposit;
            }
        }
    }

    return {
        route: bestRoute,
        distance: bestDistance
    };
}

function formatDistance(meters) {

    if (meters >= 1000) {
        return (meters / 1000).toFixed(2) + " км";
    }

    return Math.round(meters) + " м";
}
function showResult(points, result, matrix) {

    const resultInfo = document.getElementById("resultInfo");
    const routeResult = document.getElementById("routeResult");

    resultInfo.replaceChildren();
    routeResult.replaceChildren();

    const info = document.createElement("div");
    info.className = "result-card";

    const totalWeight = points
        .slice(1)
        .reduce((sum, point) => sum + point.weight, 0);

    info.textContent =
        `Загальна відстань: ${formatDistance(result.distance)}. ` +
        `Кількість пунктів доставки: ${points.length - 1}. ` +
        `Загальна вага вантажу: ${totalWeight} кг.`;

    resultInfo.appendChild(info);

    result.route.forEach((pointIndex, order) => {

        const point = points[pointIndex];

        const item = document.createElement("div");
        item.className = "route-item";

        const title = document.createElement("strong");

        title.textContent =
            `${order + 1}. ${point.name}`;

        const address = document.createElement("div");
        address.className = "route-address";
        address.textContent = `Адреса: ${point.address}`;

        item.appendChild(title);
        item.appendChild(address);

        if (pointIndex !== 0) {

            const weight = document.createElement("div");

            weight.textContent =
                `Вантаж: ${point.weight} кг`;

            item.appendChild(weight);
        }

        if (order < result.route.length - 1) {

            const nextIndex = result.route[order + 1];

            const distance = document.createElement("div");

            distance.className = "route-address";

            distance.textContent =
                `Відстань до наступного пункту: ${
                    formatDistance(matrix[pointIndex][nextIndex])
                }`;

            item.appendChild(distance);
        }

        routeResult.appendChild(item);
    });

    results.hidden = false;
}

form.addEventListener("submit", async function(event) {

    event.preventDefault();

    errorElement.textContent = "";
    document.getElementById("saveMessage").textContent = "";
    results.hidden = true;
    optimizedRoute = null;

    const startName = document.getElementById("startName").value.trim();
    const startAddress = document.getElementById("startAddress").value.trim();

    const iterations = Number(document.getElementById("iterations").value);
    const antCount = Number(document.getElementById("ants").value);

    let deliveries;

    try {
        deliveries = parseDeliveries(
            document.getElementById("deliveryPoints").value
        );
    } catch (error) {
        errorElement.textContent = error.message;
        return;
    }

    if (!startName || startAddress.length < 5) {
        errorElement.textContent =
            "Введіть назву та повну адресу початкового пункту.";
        return;
    }

    if (
        !Number.isInteger(iterations) ||
        iterations < 10 ||
        iterations > 500 ||
        !Number.isInteger(antCount) ||
        antCount < 5 ||
        antCount > 100
    ) {
        errorElement.textContent =
            "Перевірте параметри оптимізації.";
        return;
    }

    optimizeBtn.disabled = true;
    optimizeBtn.textContent = "Виконується оптимізація...";

    try {

        const points = [
            {
                name: startName,
                address: startAddress,
                weight: 0
            },
            ...deliveries
        ];

        const geocoded = [];

        for (let i = 0; i < points.length; i++) {

            errorElement.textContent =
                `Перевірка адрес: ${i + 1} із ${points.length}...`;

            if (i > 0) {
                await delay(1100);
            }

            const location = await geocodeAddress(points[i].address);

            geocoded.push({
                ...points[i],
                ...location
            });
        }

        errorElement.textContent =
            "Розрахунок відстаней між пунктами...";

        const matrix = await getDistanceMatrix(geocoded);

        errorElement.textContent =
            "Виконується мурашина оптимізація маршруту...";

        const result = antColonyOptimization(
            matrix,
            iterations,
            antCount
        );

        optimizedRoute = {
            points: geocoded.map(point => ({
                name: point.name,
                address: point.address,
                weight: point.weight
            })),
            route: result.route,
            distance: result.distance,
            iterations,
            antCount,
            createdAt: new Date().toISOString()
        };

        showResult(geocoded, result, matrix);

        errorElement.textContent = "";

        results.scrollIntoView({
            behavior: "smooth",
            block: "start"
        });

    } catch (error) {

        errorElement.textContent =
            error.message || "Помилка під час побудови маршруту.";

    } finally {

        optimizeBtn.disabled = false;
        optimizeBtn.textContent = "Оптимізувати маршрут";
    }

});

document.getElementById("saveBtn")
.addEventListener("click", function() {

    if (!optimizedRoute) {
        return;
    }

    let savedRoutes = [];

    try {
        savedRoutes = JSON.parse(
            localStorage.getItem(ROUTE_KEY) || "[]"
        );

        if (!Array.isArray(savedRoutes)) {
            savedRoutes = [];
        }

        savedRoutes.push(optimizedRoute);

        localStorage.setItem(
            ROUTE_KEY,
            JSON.stringify(savedRoutes)
        );

        document.getElementById("saveMessage").textContent =
            "Маршрут успішно збережено.";

    } catch {

        document.getElementById("saveMessage").textContent =
            "Не вдалося зберегти маршрут у LocalStorage.";
    }

});
document.getElementById("backBtn")
.addEventListener("click", function() {
    location.href = "Data Base.html";
});

document.getElementById("logoutBtn")
.addEventListener("click", function() {

    sessionStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem("logisticDB_loginTime");

    location.replace("Login.html");
});
