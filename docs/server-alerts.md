# Alertas administrativos de recursos

## Limites

O coletor existente mede o host uma vez por minuto. Cada condição é independente:
- CPU medida ≥ 90%; rearma quando a CPU fica abaixo de 85%.
- RAM utilizada ≥ 90%; rearma abaixo de 85%.
- Maior temperatura válida da CPU ≥ 85 °C; rearma abaixo de 80 °C. Esse é um limite preventivo para o notebook servidor, não o limite crítico do sensor.

Um incidente é aberto na primeira amostra válida acima do limite, enviado uma vez por dispositivo registrado, atualizado com o pico e marcado como normalizado após recuperação. Leituras ausentes não são interpretadas como zero ou recuperação. Novas ocorrências depois da recuperação geram novos avisos.

## Entrega

A migração 0069 instala o gatilho na tabela de amostras existente e cria tabelas privadas de incidentes e sua fila. Apenas administradores com sessão válida e dispositivo registrado para push podem receber uma notificação; o worker revalida a função de administrador e a sessão imediatamente antes do envio. A migração 0070 confere a tabela de papéis diretamente nos processos privados sem JWT, mantendo a verificação via auth.uid() nas RPCs de clientes. O canal Android de notificações já configurado é reutilizado, sem expor credenciais ou valores detalhados no push. As notificações do Android precisam estar autorizadas; administradores sem dispositivo registrado ainda veem o alerta no site. O toque no aviso na versão Android atual abre o app; informações completas ficam no painel administrativo do site.

No site, a RPC `admin_server_alerts()` é restrita a administradores. O aviso aparece em qualquer página autenticada enquanto a aba é usada, uma vez por ocorrência/conta na sessão do navegador. O painel de Monitoramento mostra alertas ativos, valores medidos, pico, hora e normalização. Os incidentes resolvidos são retidos por 30 dias. O serviço tenta novamente em caso de falha de push; as tentativas são limitadas e o histórico do painel continua disponível.

## Publicação

1. Construir a imagem do site a partir da revisão aprovada, fazer backup do banco e do worker atual; aplicar as migrações 0069 e 0070 como proprietário do esquema `caderno_monitor_internal` e da função de administração (supabase_admin no servidor atual).
2. Testar em transação revertida com envio FCM desabilitado para não produzir avisos falsos reais. Verificar três limites independentes, ausência de duplicatas, recuperação, autorização e fila somente de administradores.
3. Atualizar atomicamente o arquivo `/home/italo/caderno-fcm/worker.py` a partir de `scripts/caderno_fcm_worker.py` e preservar modo 0700. Não copiar ou alterar `service-account.json`. O worker existente é um processo contínuo iniciado pelo cron a cada minuto e protegido por `worker.lock`. Depois da troca de arquivo, confirmar o PID exato (argumentos /usr/bin/python3 e /home/italo/caderno-fcm/worker.py) e interromper somente esse processo para que o cron o reinicie com o novo código. Nenhum cron adicional é necessário.
4. Publicar o site e conferir a RPC sem autorização (deve negar), a coleta contínua, o worker ativo e as rotas públicas. Não emitir push falso de teste sem autorização específica; os testes locais usam um cliente FCM simulado.
5. Em caso de falha, restaurar a imagem/script anterior; o monitoramento e as notificações de grupos anteriores continuam compatíveis com o novo esquema.
