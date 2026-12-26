# Monitoramento de temperatura da CPU

O coletor do host Linux (`scripts/caderno_monitor.py`) lê sensores da CPU no sysfs, sem dependência de pacotes adicionais. A maior temperatura válida em °C e o limite crítico do mesmo sensor (se disponível) são gravados junto às métricas a cada minuto. A leitura de zonas ACPI genéricas, discos e bateria não é usada como temperatura da CPU. Se não houver sensor identificado ou a leitura falhar, os campos permanecem nulos; CPU, RAM e demais métricas continuam funcionando.

A migração `0068_admin_server_temperature.sql` amplia apenas o retorno de histórico da RPC administrativa, incluindo `cpu_temp_c`. Os registros anteriores à mudança continuam válidos, exibindo uma lacuna no histórico térmico. O painel mostra o grau Celsius e o limite crítico reportado pelo hardware, não um percentual nem um limite operacional recomendado.

## Publicação
1. Verificar o backup e a versão atual do servidor.
2. Preparar a imagem do site com a revisão aprovada. Aplicar a migração 0068 como proprietário original da RPC (supabase_admin no servidor atual), mantendo as mesmas permissões administrativas.
3. Atualizar o coletor executado pelo cron existente no host (`/home/italo/caderno-monitor/caderno_monitor.py`), mantendo um backup do script anterior; copiar de forma atômica, preservar permissão e usar o mesmo `flock` da coleta. Não criar outro cron.
4. Executar uma coleta com o bloqueio existente e verificar o campo numérico de temperatura na última amostra. Confirmar a RPC administrativa e o histórico, sem expor valores a usuários comuns.
5. Publicar o site e registrar o commit correspondente no GitHub. Em caso de falha, reativar o script/imagem anteriores; a migração é retrocompatível.

## Métricas de conexão
O coletor usa a rota IPv4 padrão de menor métrica e a classificação das interfaces físicas do sysfs. Captura conexão principal, presença de sinal Ethernet/Wi-Fi, velocidade negociada da porta Ethernet e deltas dos contadores de bytes no mesmo intervalo da amostra de CPU (~1 s). Não executa teste de velocidade, não altera a rede e não armazena IP, MAC ou SSID. Troca de rota, reinício de contador e ausência de leitura geram valores nulos. A RPC administrativa existente já retorna o JSON completo da última amostra; não há migração, nenhuma ampliação de acesso e amostras antigas continuam válidas. A coleta usa o mesmo cron e lock.