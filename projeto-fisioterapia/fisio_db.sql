-- Banco da clínica de fisioterapia | MySQL 8.0
-- Execute uma vez em um banco novo. Os registros abaixo são fictícios.
SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS fisio_db
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_0900_ai_ci;

USE fisio_db;

CREATE TABLE usuarios (
    id_usuario INT NOT NULL AUTO_INCREMENT,
    nome VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL,
    senha_hash VARCHAR(255) NOT NULL,
    PRIMARY KEY (id_usuario),
    CONSTRAINT uq_usuarios_email UNIQUE (email)
) ENGINE = InnoDB;

CREATE TABLE pacientes (
    id_paciente INT NOT NULL AUTO_INCREMENT,
    nome VARCHAR(120) NOT NULL,
    cpf_criptografado VARBINARY(64) NOT NULL,
    telefone VARCHAR(20) NOT NULL,
    email VARCHAR(120) NULL,
    PRIMARY KEY (id_paciente)
) ENGINE = InnoDB;

CREATE TABLE planos_tratamento (
    id_plano INT NOT NULL AUTO_INCREMENT,
    id_paciente INT NOT NULL,
    titulo VARCHAR(120) NOT NULL,
    descricao TEXT NULL,
    PRIMARY KEY (id_plano),
    CONSTRAINT fk_planos_pacientes
        FOREIGN KEY (id_paciente) REFERENCES pacientes (id_paciente)
) ENGINE = InnoDB;

CREATE TABLE sessoes (
    id_sessao INT NOT NULL AUTO_INCREMENT,
    id_plano INT NOT NULL,
    data_sessao DATETIME NOT NULL,
    PRIMARY KEY (id_sessao),
    INDEX idx_sessoes_data (data_sessao),
    CONSTRAINT fk_sessoes_planos
        FOREIGN KEY (id_plano) REFERENCES planos_tratamento (id_plano)
) ENGINE = InnoDB;

START TRANSACTION;

-- Senha de demonstração: Fisio@2027. Os hashes usam bcrypt, custo 10.
INSERT INTO usuarios (id_usuario, nome, email, senha_hash) VALUES
    (1, 'Ana Lima', 'ana@fisio.test', '$2b$10$iQpkEgCwOJ7Pdg.uHU.jF.55oaN8Nd/b7gp.tA/SVRs2vEBJ0lSQW'),
    (2, 'Rafael Alves', 'rafael@fisio.test', '$2b$10$q5fTQqwdEGIq4DT40JtrMeTHXKr0uBIK1RkYwzedb4TXSTvTo.vxS'),
    (3, 'Clara Duarte', 'clara@fisio.test', '$2b$10$ggzlrMow28RAmijBAbsd1OYwqzmoXesB.qIBJFw9OCsYVc.OEBw1a');

-- CPF fictício protegido por AES-256-GCM. O campo guarda IV (12 bytes),
-- etiqueta de autenticação (16 bytes) e CPF cifrado (11 bytes).
-- CPF_CHAVE_HEX=bc0d1598bd779b2cab3a570988ddd89c69cfc9f29914703ac0b53e1c1bc208e7
-- A chave acima serve apenas para estes dados fictícios.
INSERT INTO pacientes (id_paciente, nome, cpf_criptografado, telefone, email) VALUES
    (1, 'Beatriz Mendes', X'a42d38f1fc31a807537b13df1ce5e20c0ba06061dac1464c406992ef3f654d0ac3fa4755ecdd38', '(11) 90000-0011', 'beatriz@paciente.test'),
    (2, 'Daniel Rocha', X'84dfebe778efd4abe0c770c2b25afdbfe7b0bc7958a51946a484511f38bb4edebc40931a7a78e7', '(11) 90000-0012', 'daniel@paciente.test'),
    (3, 'Marina Costa', X'e9546cc8ae106bed88a414f3b9c097ca07b73102c7275e582af1bb64602cf3096ea773497628b5', '(11) 90000-0013', NULL);

INSERT INTO planos_tratamento (id_plano, id_paciente, titulo, descricao) VALUES
    (1, 1, 'Reabilitação de joelho', 'Exercícios de mobilidade e fortalecimento.'),
    (2, 1, 'Treino de equilíbrio', 'Exercícios de estabilidade e coordenação.'),
    (3, 2, 'Mobilidade de ombro', 'Exercícios de amplitude de movimento.');

INSERT INTO sessoes (id_sessao, id_plano, data_sessao) VALUES
    (1, 1, '2027-01-12 14:00:00'),
    (2, 1, '2027-01-26 14:00:00'),
    (3, 2, '2027-01-15 10:30:00');

COMMIT;
