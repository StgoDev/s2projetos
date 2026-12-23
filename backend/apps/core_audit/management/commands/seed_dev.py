"""Alias `seed_dev` apontando para `seed_inicial` para compatibilidade entre Makefile e Guia."""

from django.core.management import call_command
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = "Executa o seed local de desenvolvimento (`seed_inicial`)."

    def handle(self, *args, **options):
        call_command("seed_inicial")
