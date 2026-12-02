const express = require('express');
const db = require('../db');
const router = express.Router();

const GENEROS = ['Masculino', 'Feminino', 'Unissex'];

// Valida os dados do formulário. Retorna mensagem de erro ou null.
function validar(d) {
  if (!d.nome || d.nome.length < 2) return 'O nome deve ter pelo menos 2 caracteres.';
  if (!d.marca_id) return 'Selecione uma marca.';
  if (!GENEROS.includes(d.genero)) return 'Selecione um gênero válido.';
  if (!Number.isInteger(d.volume_ml) || d.volume_ml <= 0) return 'O volume deve ser um número inteiro maior que zero.';
  if (isNaN(d.preco) || d.preco < 0) return 'O preço deve ser um número válido (zero ou maior).';
  if (!Number.isInteger(d.estoque) || d.estoque < 0) return 'O estoque deve ser um número inteiro (zero ou maior).';
  return null;
}

// Converte o corpo do formulário em dados tratados
function lerForm(body) {
  return {
    nome: (body.nome || '').trim(),
    marca_id: parseInt(body.marca_id, 10) || null,
    genero: body.genero,
    volume_ml: parseInt(body.volume_ml, 10),
    preco: parseFloat(String(body.preco).replace(',', '.')),
    estoque: parseInt(body.estoque, 10)
  };
}

async function listarMarcas() {
  const [marcas] = await db.query('SELECT id, nome FROM marcas ORDER BY nome');
  return marcas;
}

// LISTAR com busca, filtros e ordenação
router.get('/', async (req, res) => {
  try {
    const busca = (req.query.busca || '').trim();
    const marca = req.query.marca || '';
    const genero = req.query.genero || '';
    const ordem = req.query.ordem || 'nome';

    // Lista segura de ordenações (nunca colocar texto do usuário direto no SQL)
    const ordenacoes = {
      nome: 'p.nome ASC',
      preco_asc: 'p.preco ASC',
      preco_desc: 'p.preco DESC',
      estoque: 'p.estoque ASC'
    };
    const orderBy = ordenacoes[ordem] || ordenacoes.nome;

    let sql = `SELECT p.*, m.nome AS marca_nome
               FROM perfumes p JOIN marcas m ON m.id = p.marca_id
               WHERE 1=1`;
    const params = [];

    if (busca) { sql += ' AND p.nome LIKE ?'; params.push('%' + busca + '%'); }
    if (marca) { sql += ' AND p.marca_id = ?'; params.push(marca); }
    if (GENEROS.includes(genero)) { sql += ' AND p.genero = ?'; params.push(genero); }

    sql += ' ORDER BY ' + orderBy;

    const [perfumes] = await db.query(sql, params);
    const marcas = await listarMarcas();

    res.render('perfumes/lista', {
      perfumes, marcas, generos: GENEROS,
      filtros: { busca, marca, genero, ordem },
      erro: req.query.erro || null
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao listar perfumes.');
  }
});

// FORMULÁRIO NOVO
router.get('/novo', async (req, res) => {
  try {
    res.render('perfumes/form', {
      perfume: { estoque: 0 }, marcas: await listarMarcas(), generos: GENEROS, erro: null
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar o formulário.');
  }
});

// SALVAR NOVO
router.post('/', async (req, res) => {
  const dados = lerForm(req.body);
  const erro = validar(dados);
  try {
    if (erro) {
      return res.render('perfumes/form', { perfume: dados, marcas: await listarMarcas(), generos: GENEROS, erro });
    }
    await db.query(
      'INSERT INTO perfumes (nome, marca_id, genero, volume_ml, preco, estoque) VALUES (?, ?, ?, ?, ?, ?)',
      [dados.nome, dados.marca_id, dados.genero, dados.volume_ml, dados.preco, dados.estoque]
    );
    res.redirect('/perfumes');
  } catch (e) {
    console.error(e);
    res.render('perfumes/form', {
      perfume: dados, marcas: await listarMarcas(), generos: GENEROS,
      erro: 'Não foi possível salvar o perfume.'
    });
  }
});

// FORMULÁRIO EDITAR
router.get('/:id/editar', async (req, res) => {
  try {
    const [linhas] = await db.query('SELECT * FROM perfumes WHERE id = ?', [req.params.id]);
    if (linhas.length === 0) return res.redirect('/perfumes');
    res.render('perfumes/form', {
      perfume: linhas[0], marcas: await listarMarcas(), generos: GENEROS, erro: null
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar o perfume.');
  }
});

// SALVAR EDIÇÃO
router.post('/:id', async (req, res) => {
  const dados = lerForm(req.body);
  dados.id = req.params.id;
  const erro = validar(dados);
  try {
    if (erro) {
      return res.render('perfumes/form', { perfume: dados, marcas: await listarMarcas(), generos: GENEROS, erro });
    }
    await db.query(
      'UPDATE perfumes SET nome=?, marca_id=?, genero=?, volume_ml=?, preco=?, estoque=? WHERE id=?',
      [dados.nome, dados.marca_id, dados.genero, dados.volume_ml, dados.preco, dados.estoque, req.params.id]
    );
    res.redirect('/perfumes');
  } catch (e) {
    console.error(e);
    res.render('perfumes/form', {
      perfume: dados, marcas: await listarMarcas(), generos: GENEROS,
      erro: 'Não foi possível atualizar o perfume.'
    });
  }
});

// EXCLUIR
router.post('/:id/excluir', async (req, res) => {
  try {
    await db.query('DELETE FROM perfumes WHERE id = ?', [req.params.id]);
    res.redirect('/perfumes');
  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.redirect('/perfumes?erro=' + encodeURIComponent('Não é possível excluir: este perfume já foi vendido em algum pedido.'));
    }
    console.error(e);
    res.status(500).send('Erro ao excluir o perfume.');
  }
});

module.exports = router;