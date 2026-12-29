import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Play } from 'lucide-react';

export function VariantCode() {
  const navigate = useNavigate();
  const [variantCode, setVariantCode] = useState('');
  const [codeError, setCodeError] = useState('');

  const handleOpenVariant = (event: FormEvent) => {
    event.preventDefault();
    const normalized = variantCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{1,12}$/.test(normalized)) {
      setCodeError('Введите код варианта латинскими буквами и цифрами, без пробелов и символов.');
      return;
    }
    setCodeError('');
    navigate(`/v/${normalized}`);
  };

  return (
    <div className="variant-code-panel">
      <form onSubmit={handleOpenVariant} noValidate>
        <div className="variant-code-head">
          <span className="variant-code-icon" aria-hidden="true">
            <KeyRound size={16} />
          </span>
          <label htmlFor="home-variant-code">Код варианта</label>
        </div>
        <div className="variant-code-input-row">
          <input
            id="home-variant-code"
            value={variantCode}
            onChange={(event) => {
              setVariantCode(event.target.value);
              if (codeError) setCodeError('');
            }}
            placeholder="Например, K7P9M2"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={12}
            aria-describedby={codeError ? 'home-variant-code-error' : undefined}
            aria-invalid={Boolean(codeError)}
          />
          <button type="submit" className="ui-button ui-button-primary">
            Открыть вариант
            <Play aria-hidden="true" />
          </button>
        </div>
        {codeError && (
          <p id="home-variant-code-error" className="form-error" role="alert">
            {codeError}
          </p>
        )}
      </form>
    </div>
  );
}
