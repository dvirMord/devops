FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
WORKDIR /app
EXPOSE 5150
ENV ASPNETCORE_HTTP_PORTS=5150
ENV ASPNETCORE_ENVIRONMENT=Development

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY ["Synchronizer.csproj", "./"]
RUN dotnet restore "./Synchronizer.csproj"
COPY . .
RUN dotnet publish "Synchronizer.csproj" -c Release -o /app/publish /p:UseAppHost=false

FROM base AS final
WORKDIR /app
COPY --from=build /app/publish .

ENTRYPOINT ["dotnet", "Synchronizer.dll"]
