import { useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { AVATAR_FILE_ACCEPT, MAX_AVATAR_BYTES, avatarMimeType, readAvatarDataUrl } from "../avatar";

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject();
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function CharacterPortrait({ avatar, initial, onChange, children }: {
  avatar?: string | null;
  initial: string;
  onChange: (avatar: string) => void;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const selection = useRef(0);
  const updateAvatar = useRef(onChange);
  const [error, setError] = useState("");

  useEffect(() => () => { selection.current += 1; }, []);
  useEffect(() => { updateAvatar.current = onChange; }, [onChange]);

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    const request = ++selection.current;
    setError("");
    const mime = avatarMimeType(file.name);
    if (!mime) {
      setError("Выберите изображение PNG, JPG, JPEG, SVG, GIF или WebP.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError(`Размер аватара не должен превышать ${MAX_AVATAR_BYTES / 1024 ** 2} МиБ.`);
      return;
    }

    try {
      const data = readAvatarDataUrl(await readAsDataUrl(new Blob([file], { type: mime })));
      if (!data) throw new Error("Invalid avatar data");
      const image = new Image();
      image.src = data;
      await image.decode();
      if (request === selection.current) updateAvatar.current(data);
    } catch {
      if (request === selection.current) setError("Не удалось открыть изображение. Выберите другой файл.");
    }
  }

  const buttonLabel = avatar ? "Изменить аватар персонажа" : "Установить аватар персонажа";
  return (
    <div className="workbench-identity">
      <button
        aria-label={buttonLabel}
        className="workbench-portrait"
        title={buttonLabel}
        type="button"
        onClick={() => input.current?.click()}
      >
        {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{initial}</span>}
      </button>
      <input ref={input} hidden type="file" accept={AVATAR_FILE_ACCEPT} onChange={chooseFile} />
      <div className="workbench-identity-text">
        {children}
        {error && <p className="workbench-portrait-error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
