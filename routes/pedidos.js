const express = require('express');
const db = require('../db');
const router = express.Router();

const STATUS = ['Pendente', 'Pago', 'Enviado', 'Entregue', 'Cancelado'];

// Erro "esperado" (regra de negócio), diferente de erro técnico
class ErroNegocio extends Error {}

async function renderNovo(res, erro, clienteId, qtd) {
  const [clientes] = await db.query('SELECT id, nome FROM clientes ORDER BY nome');
  const [perfumes] = await db.query(
    `SELECT p.id, p.nome, p.volume_ml, p.preco, p.estoque, m.nome AS marca_nome
     FROM perfumes p JOIN marcas m ON m.id = p.marca_id
     WHERE p.estoque > 0 ORDER BY m.nome, p.nome`
  );
  res.render('pedidos/novo', { clientes, perfumes, erro, clienteId: clienteId || '', qtd: qtd || {} });
}

// LISTAR (filtro por status e por cliente)
router.get('/', async (req, res) => {
  try {
    const status = req.query.status || '';
    const busca = (req.query.busca || '').trim();

    let sql = `SELECT p.*, c.nome AS cliente_nome
               FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
               WHERE 1=1`;
    const params = [];
    if (STATUS.includes(status)) { sql += ' AND p.status = ?'; params.push(status); }
    if (busca) { sql += ' AND c.nome LIKE ?'; params.push('%' + busca + '%'); }
    sql += ' ORDER BY p.data_pedido DESC, p.id DESC';

    const [pedidos] = await db.query(sql, params);
    res.render('pedidos/lista', {
      pedidos, statusLista: STATUS, filtros: { status, busca }, erro: req.query.erro || null
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao listar pedidos.');
  }
});

// FORMULÁRIO NOVO PEDIDO
router.get('/novo', async (req, res) => {
  try {
    await renderNovo(res, null);
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar o formulário.');
  }
});

// SALVAR NOVO PEDIDO (com transação)
router.post('/', async (req, res) => {
  const clienteId = parseInt(req.body.cliente_id, 10);
// Lê os campos qtd_<id> do formulário e monta { id: quantidade }
const qtd = {};
for (const [campo, valor] of Object.entries(req.body)) {
  if (campo.startsWith('qtd_')) qtd[campo.slice(4)] = valor;
}
  // Monta a lista de itens com quantidade > 0
  const itens = [];
  for (const [id, q] of Object.entries(qtd)) {
    const n = parseInt(q, 10);
    if (n > 0) itens.push({ perfume_id: parseInt(id, 10), quantidade: n });
  }

  const conn = await db.getConnection();
  try {
    if (!clienteId) throw new ErroNegocio('Selecione um cliente.');
    if (itens.length === 0) throw new ErroNegocio('Informe a quantidade de pelo menos um perfume.');

    await conn.beginTransaction();

    const [cl] = await conn.query('SELECT id FROM clientes WHERE id = ?', [clienteId]);
    if (cl.length === 0) throw new ErroNegocio('Cliente inválido.');

    const [ped] = await conn.query('INSERT INTO pedidos (cliente_id) VALUES (?)', [clienteId]);
    const pedidoId = ped.insertId;

    let total = 0;
    for (const it of itens) {
      // FOR UPDATE trava a linha para ninguém alterar o estoque ao mesmo tempo
      const [p] = await conn.query(
        'SELECT id, nome, preco, estoque FROM perfumes WHERE id = ? FOR UPDATE', [it.perfume_id]
      );
      if (p.length === 0) throw new ErroNegocio('Perfume inválido no pedido.');
      if (p[0].estoque < it.quantidade) {
        throw new ErroNegocio(`Estoque insuficiente para "${p[0].nome}". Disponível: ${p[0].estoque}.`);
      }
      const preco = Number(p[0].preco);
      total += preco * it.quantidade;

      await conn.query(
        'INSERT INTO itens_pedido (pedido_id, perfume_id, quantidade, preco_unitario) VALUES (?, ?, ?, ?)',
        [pedidoId, it.perfume_id, it.quantidade, preco]
      );
    await conn.query('UPDATE perfumes SET estoque = estoque - ? WHERE id = ?', [it.quantidade, it.perfume_id]);    }

    await conn.query('UPDATE pedidos SET total = ? WHERE id = ?', [total.toFixed(2), pedidoId]);
    await conn.commit();
    res.redirect('/pedidos/' + pedidoId);
  } catch (e) {
    await conn.rollback();
    if (e instanceof ErroNegocio) {
      return renderNovo(res, e.message, clienteId, qtd).catch(() => res.status(500).send('Erro.'));
    }
    console.error(e);
    renderNovo(res, 'Não foi possível salvar o pedido.', clienteId, qtd)
      .catch(() => res.status(500).send('Erro ao salvar o pedido.'));
  } finally {
    conn.release();
  }
});

// DETALHE DO PEDIDO
router.get('/:id', async (req, res) => {
  try {
    const [peds] = await db.query(
      `SELECT p.*, c.nome AS cliente_nome, c.email AS cliente_email
       FROM pedidos p JOIN clientes c ON c.id = p.cliente_id WHERE p.id = ?`, [req.params.id]
    );
    if (peds.length === 0) return res.redirect('/pedidos');
    const [itens] = await db.query(
      `SELECT i.*, pf.nome AS perfume_nome, pf.volume_ml
       FROM itens_pedido i JOIN perfumes pf ON pf.id = i.perfume_id
       WHERE i.pedido_id = ?`, [req.params.id]
    );
    res.render('pedidos/detalhe', {
      pedido: peds[0], itens, statusLista: STATUS, erro: req.query.erro || null
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Erro ao carregar o pedido.');
  }
});

// ATUALIZAR STATUS (cancelar devolve o estoque)
router.post('/:id/status', async (req, res) => {
  const novo = req.body.status;
  const id = req.params.id;
  const voltar = (msg) => res.redirect('/pedidos/' + id + (msg ? '?erro=' + encodeURIComponent(msg) : ''));

  if (!STATUS.includes(novo)) return voltar('Status inválido.');

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [peds] = await conn.query('SELECT status FROM pedidos WHERE id = ? FOR UPDATE', [id]);
    if (peds.length === 0) { await conn.rollback(); return res.redirect('/pedidos'); }
    const atual = peds[0].status;

    if (atual === 'Cancelado' && novo !== 'Cancelado') {
      await conn.rollback();
      return voltar('Um pedido cancelado não pode ser reaberto.');
    }

    if (novo === 'Cancelado' && atual !== 'Cancelado') {
      await conn.query(
        `UPDATE perfumes pf JOIN itens_pedido i ON i.perfume_id = pf.id
         SET pf.estoque = pf.estoque + i.quantidade WHERE i.pedido_id = ?`, [id]
      );
    }

    await conn.query('UPDATE pedidos SET status = ? WHERE id = ?', [novo, id]);
    await conn.commit();
    voltar();
  } catch (e) {
    await conn.rollback();
    console.error(e);
    voltar('Não foi possível atualizar o status.');
  } finally {
    conn.release();
  }
});

// EXCLUIR (devolve o estoque se o pedido não estava cancelado)
router.post('/:id/excluir', async (req, res) => {
  const id = req.params.id;
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [peds] = await conn.query('SELECT status FROM pedidos WHERE id = ? FOR UPDATE', [id]);
    if (peds.length > 0) {
      if (peds[0].status !== 'Cancelado') {
        await conn.query(
          `UPDATE perfumes pf JOIN itens_pedido i ON i.perfume_id = pf.id
           SET pf.estoque = pf.estoque + i.quantidade WHERE i.pedido_id = ?`, [id]
        );
      }
      await conn.query('DELETE FROM pedidos WHERE id = ?', [id]); // itens saem junto (ON DELETE CASCADE)
    }
    await conn.commit();
    res.redirect('/pedidos');
  } catch (e) {
    await conn.rollback();
    console.error(e);
    res.redirect('/pedidos?erro=' + encodeURIComponent('Não foi possível excluir o pedido.'));
  } finally {
    conn.release();
  }
});

module.exports = router;