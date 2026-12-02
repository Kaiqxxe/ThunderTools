; =============================================================================
; ThunderTools — Customização Oficial do Instalador NSIS
; Portal Oficial: https://thundertools.app.br
; =============================================================================

!macro customHeader
  BrandingText "ThunderTools v${VERSION}  •  thundertools.app.br"
!macroend

!macro customWelcomePage
  !insertmacro skipPageIfUpdated
  !define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao ThunderTools v${VERSION}"
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_WELCOMEPAGE_TEXT "Este assistente instalará o ThunderTools — suíte oficial de diagnóstico, telemetria em tempo real e manutenção segura para Windows.$\r$\n$\r$\n• Ferramentas nativas e verificadas do Windows$\r$\n• Zero anúncios ou coleta de dados pessoais$\r$\n• Portal oficial: thundertools.app.br$\r$\n$\r$\nFeche outros aplicativos antes de prosseguir e clique em Avançar."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  !ifndef HIDE_RUN_AFTER_FINISH
    Function StartApp
      ${if} ${isUpdated}
        StrCpy $1 "--updated"
      ${else}
        StrCpy $1 ""
      ${endif}
      ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
    FunctionEnd

    !define MUI_FINISHPAGE_RUN
    !define MUI_FINISHPAGE_RUN_TEXT "Iniciar o ThunderTools agora"
    !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !endif

  !define MUI_FINISHPAGE_TITLE "ThunderTools instalado com sucesso!"
  !define MUI_FINISHPAGE_TITLE_3LINES
  !define MUI_FINISHPAGE_TEXT "O ThunderTools v${VERSION} foi instalado e configurado no seu Windows.$\r$\n$\r$\nOs atalhos oficiais foram criados na Área de Trabalho e no Menu Iniciar. Clique em Concluir para finalizar."
  !define MUI_FINISHPAGE_LINK "Visitar portal oficial: thundertools.app.br"
  !define MUI_FINISHPAGE_LINK_LOCATION "https://thundertools.app.br"
  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Desinstalar o ThunderTools v${VERSION}"
  !define MUI_WELCOMEPAGE_TITLE_3LINES
  !define MUI_WELCOMEPAGE_TEXT "Este assistente removerá os arquivos do aplicativo ThunderTools e seus atalhos do Windows com segurança.$\r$\n$\r$\nSeus arquivos pessoais e relatórios exportados não serão afetados.$\r$\n$\r$\nClique em Avançar para continuar."
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Publisher" "ThunderTools"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "URLInfoAbout" "https://thundertools.app.br"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "HelpLink" "https://thundertools.app.br/#faq"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "URLUpdateInfo" "https://thundertools.app.br/#download"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "Comments" "Suíte oficial de diagnóstico, telemetria e manutenção segura para Windows"
!macroend
