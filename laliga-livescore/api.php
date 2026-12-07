<?php
declare(strict_types=1);

session_start();

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

const DB_FILE = __DIR__ . '/database.json';

function sendJson(array $payload, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    exit;
}

function readDb(): array
{
    if (!file_exists(DB_FILE)) {
        sendJson(['error' => 'File database.json tidak ditemukan di server.'], 500);
    }
    $raw = file_get_contents(DB_FILE);
    $data = json_decode($raw ?: '{}', true);
    if (!is_array($data)) {
        sendJson(['error' => 'Format database.json rusak.'], 500);
    }
    if (!isset($data['favoriteTeamIds']) || !is_array($data['favoriteTeamIds'])) {
        $data['favoriteTeamIds'] = [];
    }
    if (!isset($data['matches']) || !is_array($data['matches'])) {
        $data['matches'] = [];
    }
    if (!isset($data['teams']) || !is_array($data['teams'])) {
        $data['teams'] = [];
    }
    return $data;
}

function writeDb(array $data): void
{
    $data['meta']['updatedAt'] = gmdate('c');
    $encoded = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT);
    if ($encoded === false) {
        sendJson(['error' => 'Gagal mengenkode JSON.'], 500);
    }
    $ok = file_put_contents(DB_FILE, $encoded . PHP_EOL, LOCK_EX);
    if ($ok === false) {
        sendJson(['error' => 'Gagal menulis ke database.json. Periksa izin tulis folder.'], 500);
    }
}

function getJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function isAdmin(): bool
{
    return !empty($_SESSION['is_admin']);
}

function requireAdmin(): void
{
    if (!isAdmin()) {
        sendJson(['error' => 'Akses ditolak. Silakan login sebagai Admin terlebih dahulu.'], 401);
    }
}

function sanitizeDbForClient(array $db): array
{
    $public = $db;
    if (isset($public['adminAuth']['password'])) {
        unset($public['adminAuth']['password']);
    }
    return $public;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$resource = $_GET['resource'] ?? 'database';
$id = isset($_GET['id']) ? (int) $_GET['id'] : null;

// 1. GET seluruh database + status sesi admin
if ($resource === 'database' && $method === 'GET') {
    $db = readDb();
    sendJson([
        'ok' => true,
        'isAdmin' => isAdmin(),
        'data' => sanitizeDbForClient($db),
    ]);
}

// 2. Auth: Login & Logout Admin
if ($resource === 'login' && $method === 'POST') {
    $body = getJsonBody();
    $username = trim((string) ($body['username'] ?? ''));
    $password = (string) ($body['password'] ?? '');
    $db = readDb();
    $expectedUser = (string) ($db['adminAuth']['username'] ?? 'admin');
    $expectedPass = (string) ($db['adminAuth']['password'] ?? 'laliga2026');

    if ($username === $expectedUser && hash_equals($expectedPass, $password)) {
        $_SESSION['is_admin'] = true;
        $_SESSION['admin_username'] = $username;
        sendJson([
            'ok' => true,
            'isAdmin' => true,
            'message' => 'Login Admin berhasil.',
        ]);
    }
    sendJson(['error' => 'Username atau password admin salah.'], 401);
}

if ($resource === 'logout' && $method === 'POST') {
    $_SESSION['is_admin'] = false;
    unset($_SESSION['admin_username']);
    sendJson([
        'ok' => true,
        'isAdmin' => false,
        'message' => 'Logout berhasil.',
    ]);
}

// 3. REST Resource: Matches (GET, POST, PUT, DELETE)
if ($resource === 'matches') {
    $db = readDb();

    if ($method === 'GET') {
        $matches = $db['matches'];
        if ($id !== null) {
            foreach ($matches as $m) {
                if ((int) $m['id'] === $id) {
                    sendJson(['ok' => true, 'match' => $m]);
                }
            }
            sendJson(['error' => 'Pertandingan tidak ditemukan.'], 404);
        }
        sendJson(['ok' => true, 'count' => count($matches), 'matches' => $matches]);
    }

    if ($method === 'POST') {
        requireAdmin();
        $body = getJsonBody();
        $homeTeamId = (int) ($body['homeTeamId'] ?? 0);
        $awayTeamId = (int) ($body['awayTeamId'] ?? 0);
        if ($homeTeamId <= 0 || $awayTeamId <= 0 || $homeTeamId === $awayTeamId) {
            sendJson(['error' => 'Pilih dua klub yang berbeda.'], 422);
        }

        $maxId = 200;
        foreach ($db['matches'] as $m) {
            if ((int) $m['id'] > $maxId) {
                $maxId = (int) $m['id'];
            }
        }

        $allowedStatus = ['SCHEDULED', 'IN_PLAY', 'PAUSED', 'FINISHED'];
        $status = in_array($body['status'] ?? '', $allowedStatus, true) ? $body['status'] : 'SCHEDULED';

        $newMatch = [
            'id' => $maxId + 1,
            'matchday' => max(1, min(38, (int) ($body['matchday'] ?? 14))),
            'date' => (string) ($body['date'] ?? date('Y-m-d')),
            'timeWib' => (string) ($body['timeWib'] ?? '20:00'),
            'homeTeamId' => $homeTeamId,
            'awayTeamId' => $awayTeamId,
            'homeScore' => ($body['homeScore'] === null || $body['homeScore'] === '') ? null : (int) $body['homeScore'],
            'awayScore' => ($body['awayScore'] === null || $body['awayScore'] === '') ? null : (int) $body['awayScore'],
            'status' => $status,
            'minute' => ($body['minute'] === null || $body['minute'] === '') ? null : (int) $body['minute'],
            'venue' => trim((string) ($body['venue'] ?? '')),
            'countedInBase' => false,
            'events' => [],
        ];

        $db['matches'][] = $newMatch;
        writeDb($db);

        sendJson([
            'ok' => true,
            'message' => 'Jadwal pertandingan baru berhasil disimpan ke database.json.',
            'match' => $newMatch,
            'data' => sanitizeDbForClient($db),
        ], 201);
    }

    if ($method === 'PUT') {
        requireAdmin();
        if ($id === null) {
            sendJson(['error' => 'Parameter id wajib diisi.'], 400);
        }
        $body = getJsonBody();
        $found = false;

        foreach ($db['matches'] as &$m) {
            if ((int) $m['id'] === $id) {
                $homeTeamId = (int) ($body['homeTeamId'] ?? $m['homeTeamId']);
                $awayTeamId = (int) ($body['awayTeamId'] ?? $m['awayTeamId']);
                if ($homeTeamId === $awayTeamId) {
                    sendJson(['error' => 'Tim tuan rumah dan tamu harus berbeda.'], 422);
                }
                $m['matchday'] = max(1, min(38, (int) ($body['matchday'] ?? $m['matchday'])));
                $m['date'] = (string) ($body['date'] ?? $m['date']);
                $m['timeWib'] = (string) ($body['timeWib'] ?? $m['timeWib']);
                $m['homeTeamId'] = $homeTeamId;
                $m['awayTeamId'] = $awayTeamId;
                $m['homeScore'] = ($body['homeScore'] === null || $body['homeScore'] === '') ? null : (int) $body['homeScore'];
                $m['awayScore'] = ($body['awayScore'] === null || $body['awayScore'] === '') ? null : (int) $body['awayScore'];
                $m['status'] = (string) ($body['status'] ?? $m['status']);
                $m['minute'] = ($body['minute'] === null || $body['minute'] === '') ? null : (int) $body['minute'];
                $m['venue'] = trim((string) ($body['venue'] ?? ($m['venue'] ?? '')));
                $found = true;
                break;
            }
        }
        unset($m);

        if (!$found) {
            sendJson(['error' => 'Pertandingan tidak ditemukan.'], 404);
        }

        writeDb($db);
        sendJson([
            'ok' => true,
            'message' => 'Data pertandingan diperbarui di database.json.',
            'data' => sanitizeDbForClient($db),
        ]);
    }

    if ($method === 'DELETE') {
        requireAdmin();
        if ($id === null) {
            sendJson(['error' => 'Parameter id wajib diisi.'], 400);
        }
        $before = count($db['matches']);
        $db['matches'] = array_values(array_filter(
            $db['matches'],
            static fn(array $m): bool => (int) $m['id'] !== $id
        ));

        if (count($db['matches']) === $before) {
            sendJson(['error' => 'Pertandingan tidak ditemukan.'], 404);
        }

        writeDb($db);
        sendJson([
            'ok' => true,
            'message' => 'Jadwal pertandingan dihapus permanen dari database.json.',
            'data' => sanitizeDbForClient($db),
        ]);
    }
}

// 4. REST Resource: Match Events (POST, DELETE)
if ($resource === 'events') {
    requireAdmin();
    $matchId = isset($_GET['match_id']) ? (int) $_GET['match_id'] : 0;
    $db = readDb();

    foreach ($db['matches'] as &$m) {
        if ((int) $m['id'] !== $matchId) {
            continue;
        }
        if (!isset($m['events']) || !is_array($m['events'])) {
            $m['events'] = [];
        }

        if ($method === 'POST') {
            $body = getJsonBody();
            $player = trim((string) ($body['player'] ?? ''));
            $minute = (int) ($body['minute'] ?? 0);
            $teamId = (int) ($body['teamId'] ?? 0);
            $type = (string) ($body['type'] ?? 'GOAL');
            if ($player === '' || $minute < 1) {
                sendJson(['error' => 'Nama pemain dan menit wajib diisi.'], 422);
            }
            $m['events'][] = [
                'teamId' => $teamId,
                'minute' => $minute,
                'type' => $type,
                'player' => $player,
            ];
            if (in_array($type, ['GOAL', 'PENALTY', 'OWN_GOAL'], true)) {
                if ($m['homeScore'] === null) $m['homeScore'] = 0;
                if ($m['awayScore'] === null) $m['awayScore'] = 0;
                $scoreForHome = ($type === 'OWN_GOAL')
                    ? ($teamId === (int) $m['awayTeamId'])
                    : ($teamId === (int) $m['homeTeamId']);
                if ($scoreForHome) {
                    $m['homeScore'] = (int) $m['homeScore'] + 1;
                } else {
                    $m['awayScore'] = (int) $m['awayScore'] + 1;
                }
            }
            writeDb($db);
            sendJson([
                'ok' => true,
                'message' => 'Kejadian pertandingan disimpan ke database.json.',
                'data' => sanitizeDbForClient($db),
            ], 201);
        }

        if ($method === 'DELETE') {
            $idx = isset($_GET['index']) ? (int) $_GET['index'] : -1;
            usort($m['events'], static fn(array $a, array $b): int => (int) $a['minute'] <=> (int) $b['minute']);
            if ($idx < 0 || $idx >= count($m['events'])) {
                sendJson(['error' => 'Kejadian tidak ditemukan.'], 404);
            }
            array_splice($m['events'], $idx, 1);
            writeDb($db);
            sendJson([
                'ok' => true,
                'message' => 'Kejadian dihapus dari database.json.',
                'data' => sanitizeDbForClient($db),
            ]);
        }
    }
    unset($m);

    sendJson(['error' => 'Pertandingan tidak ditemukan.'], 404);
}

// 5. REST Resource: Favorites (POST toggle)
if ($resource === 'favorites' && $method === 'POST') {
    $body = getJsonBody();
    $teamId = (int) ($body['teamId'] ?? 0);
    if ($teamId <= 0) {
        sendJson(['error' => 'teamId tidak valid.'], 422);
    }

    $db = readDb();
    $favs = array_map('intval', $db['favoriteTeamIds']);
    $pos = array_search($teamId, $favs, true);
    $added = false;
    if ($pos !== false) {
        array_splice($favs, $pos, 1);
    } else {
        $favs[] = $teamId;
        $added = true;
    }
    $db['favoriteTeamIds'] = array_values($favs);
    writeDb($db);

    sendJson([
        'ok' => true,
        'added' => $added,
        'data' => sanitizeDbForClient($db),
    ]);
}

// 6. REST Resource: Import JSON (POST, Admin only)
if ($resource === 'import' && $method === 'POST') {
    requireAdmin();
    $body = getJsonBody();
    if (!isset($body['teams'], $body['matches']) || !is_array($body['teams']) || !is_array($body['matches'])) {
        sendJson(['error' => 'Struktur JSON harus memiliki array teams dan matches.'], 422);
    }
    $existing = readDb();
    if (!isset($body['adminAuth']['password'])) {
        $body['adminAuth'] = $existing['adminAuth'];
    }
    if (!isset($body['favoriteTeamIds']) || !is_array($body['favoriteTeamIds'])) {
        $body['favoriteTeamIds'] = [];
    }
    writeDb($body);
    sendJson([
        'ok' => true,
        'message' => 'Database JSON berhasil diimpor ke server.',
        'data' => sanitizeDbForClient($body),
    ]);
}

sendJson(['error' => 'Endpoint REST API tidak ditemukan.'], 404);
