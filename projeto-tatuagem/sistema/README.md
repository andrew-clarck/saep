# Sistema do estúdio de tatuagem

Use Node.js 24.13.0 e MySQL 8.0.45. A aplicação segue a pasta `live_coding` com um único `app.js` e formulários HTML. Usa Express, Mustache, mysql2, dotenv, cookie-parser, jsonwebtoken e bcryptjs.

## Como iniciar

1. Execute o arquivo `../tatoo_db.sql` uma vez em uma instância MySQL nova para o exercício. Pelo MySQL Workbench, abra o script e execute-o por inteiro.
2. Abra um terminal na pasta `sistema` e rode:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

3. No arquivo `.env`, ajuste os dados da conexão MySQL e cole o valor gerado em `JWT_SECRET`. A chave de CPF do exemplo é a mesma usada para cifrar os dados fictícios do SQL.
4. Execute `npm start` e abra [http://127.0.0.1:3000](http://127.0.0.1:3000).

O login de demonstração é `ana@tatoo.test` com a senha `Tatoo@2027`. A sessão de login expira depois de uma hora. O SQL atual usa hashes bcrypt, e o login continua aceitando os registros importados com o SQL anterior.

Use os dados de demonstração apenas para o exercício. Para trabalhar com dados reais, comece com um banco sem os registros de demonstração e gere uma nova chave para `CPF_CHAVE_HEX` com o mesmo comando acima. Guarde a chave fora do código e preserve-a para ler os CPFs já gravados.
