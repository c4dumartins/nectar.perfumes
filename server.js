require('dotenv').config();
const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Rota de teste
app.get('/teste', async (req, res) => {
  try {
    const [linhas] = await db.query('SELECT * FROM perfumes');
    res.json(linhas);
  } catch (erro) {
    console.error(erro);
    res.status(500).send('Erro ao acessar o banco de dados.');
  }
});

app.use('/pedidos', require('./routes/pedidos'));
app.use('/clientes', require('./routes/clientes'));
app.use('/marcas', require('./routes/marcas'));
app.use('/perfumes', require('./routes/perfumes'));
app.get('/', (req, res) => res.redirect('/perfumes'));


const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});