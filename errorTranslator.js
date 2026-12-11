/**
 * ThunderTools — Tradutor Unificado de Erros de Impressão, Spooler, IPC & Rede
 * Converte mensagens técnicas brutas (Electron IPC, PowerShell CLIXML, WMI, TCP/IP)
 * em avisos claros, legíveis e acionáveis em Português.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.ttFormatFriendlyError = api.formatFriendlyError;
    root.ttIsMainProcessRestartError = api.isMainProcessRestartError;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function extractRawErrorMessage(err) {
    if (!err) return '';
    if (typeof err === 'string') return err.trim();
    if (typeof err.message === 'string') return err.message.trim();
    if (typeof err.error === 'string') return err.error.trim();
    if (typeof err.summary === 'string') return err.summary.trim();
    try {
      return String(err).trim();
    } catch (_) {
      return '';
    }
  }

  function stripIpcWrapperNoise(raw) {
    return String(raw || '')
      .replace(/^Error invoking remote method '[^']+':\s*/i, '')
      .replace(/^Error:\s*/i, '')
      .replace(/#< CLIXML[\s\S]*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isMainProcessRestartError(err) {
    const raw = extractRawErrorMessage(err);
    return /no handler registered for|has no listeners|channel is not registered/i.test(raw);
  }

  /**
   * @param {unknown} err
   * @param {string} [fallbackMessage]
   * @returns {string}
   */
  function formatFriendlyError(err, fallbackMessage = 'Ocorreu uma falha inesperada ao comunicar com o subsistema de impressão.') {
    const raw = extractRawErrorMessage(err);
    if (!raw) return fallbackMessage;

    const clean = stripIpcWrapperNoise(raw);
    if (!clean) return fallbackMessage;

    if (isMainProcessRestartError(raw)) {
      return 'O serviço principal do ThunderTools ainda não recarregou este recurso após a atualização. Feche o aplicativo por completo (inclusive na bandeja do relógio) e abra novamente.';
    }

    if (/access is denied|acesso negado|cannot open spooler|unauthorized|permission|eacces|eperm|elevation|administrator/i.test(clean)) {
      return 'Permissão de Administrador necessária: esta ação exige acesso elevado para gerenciar o serviço Spooler ou a fila de impressão. Reinicie o ThunderTools como Administrador.';
    }

    if (/winprint|0x8007070d/i.test(clean)) {
      return 'O processador de impressão "winprint" está corrompido no Registro do Windows (Erro 0x8007070D). Use "Reparar Ambiente do Spooler" para reconstruí-lo.';
    }

    if (/is not a function|cannot read propert|undefined is not/i.test(clean)) {
      return 'Recurso ainda não sincronizado com o processo principal em execução. Feche e reabra o ThunderTools para ativar esta função.';
    }

    if (/rpc server is unavailable|servidor rpc não está disponível|0x800706ba|spooler.*(not running|stopped|parado)/i.test(clean)) {
      return 'O serviço Spooler de Impressão do Windows está parado ou indisponível no momento. Clique em "Reiniciar Serviço" para restabelecer a comunicação.';
    }

    if (/timed?\s*out|etimedout|tempo esgotado|tempo limite|excedido/i.test(clean)) {
      return 'A impressora ou o serviço do Windows demorou demais para responder. Verifique se o equipamento está ligado, com cabo/Wi-Fi ativo, e tente novamente.';
    }

    if (/econnrefused|conexão recusada|recusou ativamente/i.test(clean)) {
      return 'A impressora recusou a conexão de rede na porta configurada (9100/515/631). Confirme se o equipamento está ligado e conectado à rede.';
    }

    if (/ehostunreach|enetunreach|enotfound|host unreachable|network is unreachable|não foi possível alcançar|name resolution/i.test(clean)) {
      return 'Impressora inacessível na rede local. Verifique o cabo/Wi-Fi ou se o roteador trocou o endereço IP da impressora via DHCP.';
    }

    if (/epipe|econnreset|broken pipe|socket hang up/i.test(clean)) {
      return 'A conexão de rede com a impressora foi interrompida antes da conclusão do teste. Tente novamente em instantes.';
    }

    if (/not found|não encontrada|não localizada|objeto não encontrado|no such printer|invalid class/i.test(clean)) {
      return 'A impressora selecionada não foi encontrada no Windows. Clique em "Atualizar WMI" e selecione um dispositivo ativo.';
    }

    if (/psinvalidoperation|exception calling|método inválido|resposta powershell inválida|<obj |at line \d+/i.test(clean)) {
      return 'O Windows retornou uma falha técnica ao consultar o driver ou a fila de impressão. Atualize a lista WMI ou reinicie o Spooler.';
    }

    // Se já estiver em português razoável, devolve limpo sem prefixos técnicos
    return clean.length > 220 ? clean.slice(0, 217) + '…' : clean;
  }

  return {
    formatFriendlyError,
    isMainProcessRestartError,
    stripIpcWrapperNoise
  };
});
