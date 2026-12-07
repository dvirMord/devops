FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS base
WORKDIR /app
# 5094 = REST API (getFrame), 18080 = TCP gateway for the engine
EXPOSE 5094
EXPOSE 18080
ENV ASPNETCORE_HTTP_PORTS=5094
ENV ASPNETCORE_ENVIRONMENT=Development

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY ["lts.csproj", "./"]
RUN dotnet restore "./lts.csproj"
COPY . .
RUN dotnet publish "lts.csproj" -c Release -o /app/publish /p:UseAppHost=false

FROM base AS final
WORKDIR /app
COPY --from=build /app/publish .

ENTRYPOINT ["dotnet", "lts.dll"]
