-- Banco do estúdio de tatuagem | MySQL 8.0
-- Execute uma vez em um banco novo. Os registros abaixo são fictícios.
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS tatoo_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_ai_ci;

USE tatoo_db;

CREATE TABLE usuarios (
    id_usuario INT NOT NULL AUTO_INCREMENT,
    nome VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL,
    senha_hash VARCHAR(255) NOT NULL,
    PRIMARY KEY (id_usuario),
    CONSTRAINT uq_usuarios_email UNIQUE (email)
) ENGINE = InnoDB;

CREATE TABLE clientes (
    id_cliente INT NOT NULL AUTO_INCREMENT,
    nome VARCHAR(120) NOT NULL,
    cpf_criptografado VARBINARY(64) NOT NULL,
    telefone VARCHAR(20) NOT NULL,
    email VARCHAR(120) NULL,
    PRIMARY KEY (id_cliente)
) ENGINE = InnoDB;

CREATE TABLE projetos (
    id_projeto INT NOT NULL AUTO_INCREMENT,
    id_cliente INT NOT NULL,
    titulo VARCHAR(120) NOT NULL,
    descricao TEXT NULL,
    PRIMARY KEY (id_projeto),
    CONSTRAINT fk_projetos_clientes
        FOREIGN KEY (id_cliente) REFERENCES clientes (id_cliente)
) ENGINE = InnoDB;

CREATE TABLE sessoes (
    id_sessao INT NOT NULL AUTO_INCREMENT,
    id_projeto INT NOT NULL,
    data_sessao DATETIME NOT NULL,
    PRIMARY KEY (id_sessao),
    INDEX idx_sessoes_data (data_sessao),
    CONSTRAINT fk_sessoes_projetos
        FOREIGN KEY (id_projeto) REFERENCES projetos (id_projeto)
) ENGINE = InnoDB;

START TRANSACTION;

-- Login de teste: qualquer e-mail de usuário abaixo com a senha Tatoo@2027.
-- Senhas de demonstração protegidas com bcrypt, custo 10.
INSERT INTO usuarios (id_usuario, nome, email, senha_hash) VALUES
    (1, 'Ana Lima', 'ana@tatoo.test', '$2b$10$h9Z8CY1CWLopusypQIiu7OD4/EISX0ukDJI2TB39NoNwwoxb0zyoq'),
    (2, 'Bruno Souza', 'bruno@tatoo.test', '$2b$10$q/nKTeH8I0BpNUwNCOozc.ka8SUUwaFkDYEq0r6vK1wVg3D4ES47C'),
    (3, 'Carla Reis', 'carla@tatoo.test', '$2b$10$x9JFu0UmASvJw5bfRhxxnepV5oXiNyf6hScYgwA2h6co6yUb39Yc6');

-- CPF fictício cifrado com AES-256-GCM. Formato binário: IV (12 bytes),
-- etiqueta de autenticação (16 bytes) e CPF cifrado (11 bytes).
-- Chave pública de demonstração, exclusiva para estes dados fictícios.
-- CPF_CHAVE_HEX=8d09b570012f04e69b21a7b845a099db76c9f52b0394909973db27127fc68a20
-- Para dados reais, gere uma chave privada e mantenha-a fora do SQL e do código.
INSERT INTO clientes (id_cliente, nome, cpf_criptografado, telefone, email) VALUES
    (1, 'Julia Mendes', X'961b455b10d242a164581dce32573e2eef51322e1fc0775f07b52a8409bc5edec0a3b7b496b0e9', '(11) 90000-0001', 'julia@cliente.test'),
    (2, 'Lucas Rocha', X'476898d482568e94ad0c97943759b049fab82ce9d518601cf166785883f3ce69e99c4cf2270b6e', '(11) 90000-0002', 'lucas@cliente.test'),
    (3, 'Marina Costa', X'10c107c892e597a740c650f77da26114ca46d65dfb61c89d250c120fcc2533f58bd188c70684db', '(11) 90000-0003', NULL);

INSERT INTO projetos (id_projeto, id_cliente, titulo, descricao) VALUES
    (1, 1, 'Ramo de lavanda', 'Traço fino no antebraço.'),
    (2, 1, 'Constelação', 'Desenho pequeno no ombro.'),
    (3, 2, 'Montanhas', 'Paisagem em preto no braço.');

INSERT INTO sessoes (id_sessao, id_projeto, data_sessao) VALUES
    (1, 1, '2027-01-12 14:00:00'),
    (2, 1, '2027-01-26 14:00:00'),
    (3, 2, '2027-01-15 10:30:00');

COMMIT;
