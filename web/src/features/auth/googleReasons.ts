/** Por que o Google não deixou entrar: o servidor manda o motivo em `?erro=`. */
export const googleReasons = new Map([
  ['google', 'Não deu para confirmar a sua conta do Google. Tente de novo.'],
  ['sem-convite', 'Esta conta do Google ainda não tem acesso. Entre com outra conta ou peça um convite para quem é responsável.'],
  ['inativo', 'O acesso desta conta está desligado. Fale com quem é responsável pelo negócio.'],
])
