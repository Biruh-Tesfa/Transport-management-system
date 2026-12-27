<?php
declare(strict_types=1);

require_once __DIR__ . '/settings.php';

class Database
{
    private PDO $pdo;

    public function __construct(array $config)
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4',
            $config['host'],
            $config['port'],
            $config['name']
        );

        $this->pdo = new PDO($dsn, $config['user'], $config['pass'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);

        $this->pdo->exec("SET time_zone = '+03:00'");
    }

    public function pdo(): PDO
    {
        return $this->pdo;
    }
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    try {
        $config = app_config();
        $database = new Database($config['db']);
        $pdo = $database->pdo();
        return $pdo;
    } catch (PDOException $error) {
        throw new RuntimeException(
            'Database connection failed. Check the database settings and import database/schema.sql and database/seed.sql.',
            0,
            $error
        );
    }
}
