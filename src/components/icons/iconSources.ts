/** Asset URLs used by both canvas-based BC buttons and DOM controls. */
export const GAME_ICONS = Object.freeze({
  accept: 'Icons/Accept.png',
  cancel: 'Icons/Cancel.png',
  character: 'Icons/Character.png',
  characterOff: 'Icons/CharacterOff.png',
  dress: 'Icons/Dress.png',
  exit: 'Icons/Exit.png',
  hideRestraints: 'Icons/Kidnap.png',
  layering: 'Icons/Layering.png',
  logo: 'Icons/Logo.png',
  private: 'Icons/Private.png',
  public: 'Icons/Public.png',
  trash: 'Icons/Trash.png',
});

/**
 * Virtual path SCE serves through its own DrawGetImage hook (the badge it draws
 * on clothing cells). Only resolves while SCE is loaded and its badge feature works.
 */
export const SCE_BADGE_ICON = 'Icons/Previews/SCE.png';
