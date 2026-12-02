"""Перевірка тестових завдань: чи справді позначений варіант є правильною відповіддю.

Модель іноді правильно розв'язує задачу в поясненні, але позначає не той варіант
(«x = 6» у розв'язку, а правильним позначено «4»). Тому правильний варіант визначаємо
самі — за полем answer, яке модель записує вже після розв'язку.
"""
import re
from fractions import Fraction

from ..schemas import QuizQuestion


def normalize(value: str) -> str:
    """Приводить запис відповіді до порівнюваного вигляду: «$x = 6$», «6», «6,0» → «6»."""
    s = str(value).strip()
    s = s.replace("$", "").replace("\\dfrac", "\\frac").replace("\\tfrac", "\\frac")
    s = s.replace("{,}", ",").replace("{.}", ".")  # десяткова кома в LaTeX: 0{,}5
    s = re.sub(r"\\[,;:! ]|\\quad|\\left|\\right", "", s)
    s = re.sub(r"^(відповідь|answer)\s*:\s*", "", s, flags=re.I)
    s = re.sub(r"^[a-zA-Zа-яА-ЯіїєґІЇЄҐ]\w*\s*=\s*", "", s)  # «x = 6» → «6»
    s = s.replace(" ", "").replace("−", "-").replace("–", "-").rstrip(".")
    s = re.sub(r"(?<=\d),(?=\d)", ".", s)  # десяткова кома
    num = to_number(s)
    if num is not None:
        return f"num:{num}"
    return s.lower()


def to_number(s: str) -> Fraction | None:
    """«6», «-2.5», «1/2», «\frac{1}{2}», «-\frac{3}{4}» → точне число; інакше None."""
    s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", s)
    if not re.fullmatch(r"[-+()\d./]+", s or "x"):
        return None
    m = re.fullmatch(r"([-+]?)\(?([\d.]+)\)?(?:/\(?([\d.]+)\)?)?", s)
    if not m:
        return None
    try:
        value = Fraction(m.group(2)) / (Fraction(m.group(3)) if m.group(3) else 1)
    except (ValueError, ZeroDivisionError):
        return None
    return -value if m.group(1) == "-" else value


def fix_correct_index(q: QuizQuestion) -> QuizQuestion | None:
    """Повертає завдання з правильним correct_index або None, якщо завдання зіпсоване."""
    norm_options = [normalize(o) for o in q.options]
    if len(set(norm_options)) != len(norm_options):
        return None  # два однакові варіанти — завдання некоректне
    if q.answer.strip():
        target = normalize(q.answer)
        matches = [i for i, o in enumerate(norm_options) if o == target]
        if len(matches) != 1:
            return None  # відповіді моделі немає серед варіантів — краще не показувати
        q.correct_index = matches[0]
        return q
    # стара відповідь без поля answer: лише перевіряємо, що номер у межах
    return q if 0 <= q.correct_index < len(q.options) else None
