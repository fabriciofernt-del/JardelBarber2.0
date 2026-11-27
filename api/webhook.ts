import { Resend } from 'resend';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local', override: true });
dotenv.config({ override: true });

function getWebhookConfig() {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const defaultRemetente = 'Barbearia do Jardel <contato@barbeariadojardel.com.br>';
  const rawRemetente = (process.env.EMAIL_REMETENTE || '').trim();
  const isInvalidPublicSender = /@(gmail|hotmail|outlook|live|yahoo|icloud|uol|bol)\./i.test(rawRemetente);
  if (isInvalidPublicSender) {
    console.warn(
      `⚠️ [webhook] EMAIL_REMETENTE configurado com domínio público ("${rawRemetente}"). Usando remetente do domínio verificado: ${defaultRemetente}`
    );
  }
  const emailRemetente = !rawRemetente || isInvalidPublicSender ? defaultRemetente : rawRemetente;
  const emailDestinoRaw = (
    process.env.EMAIL_DESTINO ||
    'jardeldssbarbeiro@gmail.com'
  ).trim();
  const destinatarios = emailDestinoRaw
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  return {
    resendApiKey,
    emailRemetente,
    destinatarios,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  try {
    const data = req.body?.record || req.body || {};

    const nome = data.nome || data.client_name || data.user_name;
    const telefone = data.telefone || data.client_phone || data.user_phone;
    const servico = data.servico || data.service || data.service_name;
    const dataAgendamento = data.data || data.date || (data.start_time ? String(data.start_time).split('T')[0] : '');
    const hora = data.hora || data.time || (data.start_time ? String(data.start_time).split('T')[1]?.substring(0, 5) : '');
    const barbeiro = data.barbeiro || data.barber_name || 'Jardel';

    if (!nome || !dataAgendamento || !hora) {
      console.warn('[webhook] Dados recebidos incompletos no webhook:', req.body);
      return res.status(400).json({
        error: 'Dados incompletos. Certifique-se de enviar nome, data e hora.',
      });
    }

    // --- 1. ENVIO DE WHATSAPP (META CLOUD API SE CONFIGURADA) ---
    let whatsappId = null;
    if (process.env.WHATSAPP_TOKEN) {
      try {
        const whatsappMessage = `✂️ *NOVO AGENDAMENTO*\n\n👤 Cliente: ${nome}\n📱 Telefone: ${telefone || 'Não informado'}\n💈 Serviço: ${servico || 'Atendimento'}\n📅 Data: ${dataAgendamento}\n⏰ Horário: ${hora}\n🧔 Barbeiro: ${barbeiro}`;

        const whatsappResponse = await fetch(
          `https://graph.facebook.com/v20.0/1120552827797911/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: '5585999451711',
              type: 'text',
              text: { body: whatsappMessage },
            }),
          }
        );

        const whatsappResult = await whatsappResponse.json();
        if (whatsappResult.messages && whatsappResult.messages.length > 0) {
          whatsappId = whatsappResult.messages[0].id;
        }
      } catch (whatsappError) {
        console.warn('[webhook] Aviso WhatsApp:', whatsappError);
      }
    }

    // --- 2. ENVIO DE E-MAIL (RESEND) ---
    const { resendApiKey, emailRemetente, destinatarios } = getWebhookConfig();
    let emailId: string | null = null;
    let emailError: string | null = null;

    if (!resendApiKey) {
      emailError = 'RESEND_API_KEY não configurada no ambiente do servidor.';
      console.error('❌ [webhook] Abortado envio de e-mail:', emailError);
    } else if (destinatarios.length === 0) {
      emailError = 'EMAIL_DESTINO não configurado.';
      console.error('❌ [webhook] Abortado envio de e-mail:', emailError);
    } else {
      const resend = new Resend(resendApiKey);
      try {
        console.log('>>> [webhook] Chamando Resend API:', {
          from: emailRemetente,
          to: destinatarios,
          subject: `Novo agendamento - ${nome}`,
        });

        const emailRes = await resend.emails.send({
          from: emailRemetente,
          to: destinatarios,
          subject: `Novo agendamento - ${nome}`,
          html: `
            <h2>Novo agendamento</h2>
            <p><strong>Cliente:</strong> ${escapeHtml(nome)}</p>
            <p><strong>Telefone:</strong> ${escapeHtml(telefone || 'Não informado')}</p>
            <p><strong>Serviço:</strong> ${escapeHtml(servico || 'Serviço da Barbearia')}</p>
            <p><strong>Data:</strong> ${escapeHtml(dataAgendamento)}</p>
            <p><strong>Horário:</strong> ${escapeHtml(hora)}</p>
          `,
        });

        console.log('<<< [webhook] Retorno Resend:', JSON.stringify(emailRes));

        if (emailRes.error) {
          emailError = emailRes.error.message || JSON.stringify(emailRes.error);
          console.error('❌ [webhook] Erro retornado pelo Resend:', emailRes.error);
        } else {
          emailId = emailRes.data?.id || null;
        }
      } catch (e: any) {
        emailError = e?.message || String(e);
        console.error('❌ [webhook] Exceção ao chamar Resend:', e);
      }
    }

    return res.status(200).json({
      success: true,
      whatsappId,
      emailSent: Boolean(emailId && !emailError),
      emailId,
      emailError,
    });
  } catch (err: any) {
    console.error('❌ [webhook] Erro interno:', err);
    return res.status(500).json({ error: 'Erro interno no servidor.', details: err.message });
  }
}
